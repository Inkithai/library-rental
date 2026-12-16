const crypto = require('crypto');
const Cart = require('../models/Cart');
const Book = require('../models/Book');
const RentalOrder = require('../models/RentalOrder');
const { getRentalFeePerBook, getRentalDurationDays } = require('../config/constants');
const { sendRentalConfirmationEmail } = require('../utils/mailer');
const { isValidObjectId } = require('../utils/validation');

function generateOrderNumber(date = new Date()) {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ORD-${yyyy}${mm}${dd}-${rand}`;
}

async function rollbackDecrements(decremented) {
  const results = await Promise.allSettled(
    decremented.map((entry) =>
      Book.findByIdAndUpdate(entry.bookId, {
        $inc: { availableCopies: entry.qty },
      })
    )
  );
  results.forEach((result, idx) => {
    if (result.status === 'rejected') {
      console.error('Stock rollback failed for book', decremented[idx].bookId, result.reason.message);
    }
  });
}

async function restoreCartItems(cartId, items) {
  try {
    const rawItems = items
      .filter((item) => item.book)
      .map((item) => ({
        _id: item._id,
        book: item.book._id || item.book,
        format: item.format,
        quantity: item.quantity,
      }));
    await Cart.findOneAndUpdate(
      { _id: cartId, items: { $size: 0 } },
      { $set: { items: rawItems } }
    );
  } catch (restoreErr) {
    console.error('Cart restore failed for cart', cartId, restoreErr.message);
  }
}

async function createOrderWithUniqueNumber(payload, maxAttempts = 3) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await RentalOrder.create({
        ...payload,
        orderNumber: generateOrderNumber(payload.orderDate),
      });
    } catch (err) {
      const isOrderNumberCollision =
        err.code === 11000 && err.keyPattern && err.keyPattern.orderNumber;
      if (!isOrderNumberCollision || attempt === maxAttempts) {
        throw err;
      }
    }
  }
  throw new Error('Could not generate a unique order number.');
}

async function checkout(req, res, next) {
  const decremented = [];
  let claimedCart = null;
  let orderCreated = false;
  let order = null;

  try {
    // Atomically claim and clear the non-empty cart to prevent double-checkout races
    claimedCart = await Cart.findOneAndUpdate(
      { user: req.user._id, 'items.0': { $exists: true } },
      { $set: { items: [] } },
      { new: false }
    ).populate('items.book');

    if (!claimedCart || claimedCart.items.length === 0) {
      return res.status(400).json({ message: 'Your rental cart is empty.' });
    }

    // Ensure every referenced book still exists and aggregate total qty per book ID
    const qtyByBook = new Map();
    const booksById = new Map();

    for (const item of claimedCart.items) {
      if (!item.book) {
        return res.status(400).json({
          message: 'One of the books in your cart is no longer available. Please refresh your cart.',
        });
      }
      if (!item.book.formats.includes(item.format)) {
        return res.status(400).json({
          message: `Format "${item.format}" is no longer available for "${item.book.title}".`,
        });
      }
      const key = String(item.book._id);
      booksById.set(key, item.book);
      qtyByBook.set(key, (qtyByBook.get(key) || 0) + item.quantity);
    }

    // Pre-check stock before decrementing
    for (const [bookId, neededQty] of qtyByBook.entries()) {
      const book = booksById.get(bookId);
      if (book.availableCopies < neededQty) {
        return res.status(409).json({
          message: `Insufficient copies for "${book.title}". Available: ${book.availableCopies}, requested: ${neededQty}.`,
        });
      }
    }

    // Atomically decrement stock per book (works on standalone MongoDB without replica set txns)
    for (const [bookId, neededQty] of qtyByBook.entries()) {
      const updated = await Book.findOneAndUpdate(
        { _id: bookId, availableCopies: { $gte: neededQty } },
        { $inc: { availableCopies: -neededQty } },
        { new: true }
      );
      if (!updated) {
        const book = booksById.get(bookId);
        return res.status(409).json({
          message: `"${book.title}" just ran out of available copies. Please review your cart and try again.`,
        });
      }
      decremented.push({ bookId, qty: neededQty });
    }

    const unitFee = getRentalFeePerBook();
    const durationDays = getRentalDurationDays();
    const orderDate = new Date();
    const dueDate = new Date(orderDate.getTime() + durationDays * 24 * 60 * 60 * 1000);

    let totalRentalFee = 0;
    const orderItems = claimedCart.items.map((item) => {
      const lineTotal = Number((unitFee * item.quantity).toFixed(2));
      totalRentalFee = Number((totalRentalFee + lineTotal).toFixed(2));
      return {
        book: item.book._id,
        title: item.book.title,
        author: item.book.author,
        format: item.format,
        quantity: item.quantity,
        unitFee,
        lineTotal,
      };
    });

    order = await createOrderWithUniqueNumber({
      user: req.user._id,
      items: orderItems,
      totalRentalFee,
      orderDate,
      dueDate,
      status: 'Active',
    });
    orderCreated = true;
  } catch (err) {
    return next(err);
  } finally {
    if (!orderCreated) {
      if (decremented.length > 0) {
        await rollbackDecrements(decremented);
      }
      if (claimedCart && claimedCart.items.length > 0) {
        await restoreCartItems(claimedCart._id, claimedCart.items);
      }
    }
  }

  // Send confirmation email via Nodemailer (non-fatal if mail transport fails)
  let emailStatus = { sent: false, mode: '', previewUrl: '', savedFilePath: '', error: '' };
  try {
    const result = await sendRentalConfirmationEmail(req.user, order);
    emailStatus = {
      sent: result.sent,
      mode: result.mode,
      previewUrl: result.previewUrl || '',
      savedFilePath: result.savedFilePath || '',
      error: '',
    };
    order.emailSent = true;
    order.emailMode = result.mode;
    order.emailPreviewUrl = result.previewUrl || result.savedFilePath || '';
    await order.save();
  } catch (mailErr) {
    console.error('Confirmation email failed:', mailErr.message);
    emailStatus.error = mailErr.message;
  }

  res.status(201).json({ order, emailStatus });
}

async function getMyOrders(req, res, next) {
  try {
    const orders = await RentalOrder.find({ user: req.user._id }).sort({ orderDate: -1 });
    res.status(200).json({ orders });
  } catch (err) {
    next(err);
  }
}

async function getOrderById(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid order ID.' });
    }

    const order = await RentalOrder.findById(id).populate('user', 'name email');
    if (!order) {
      return res.status(404).json({ message: 'Rental order not found.' });
    }

    const isOwner = Boolean(order.user && String(order.user._id) === String(req.user._id));
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to view this order.' });
    }

    res.status(200).json({ order });
  } catch (err) {
    next(err);
  }
}

async function getAllOrders(_req, res, next) {
  try {
    const orders = await RentalOrder.find()
      .populate('user', 'name email')
      .sort({ orderDate: -1 });
    res.status(200).json({ orders });
  } catch (err) {
    next(err);
  }
}

async function markOrderReturned(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid order ID.' });
    }

    const order = await RentalOrder.findOneAndUpdate(
      { _id: id, status: 'Active' },
      { status: 'Returned', returnedAt: new Date() },
      { new: true }
    );
    if (!order) {
      const existing = await RentalOrder.findById(id);
      if (!existing) {
        return res.status(404).json({ message: 'Rental order not found.' });
      }
      return res.status(400).json({ message: `Order is already marked as ${existing.status}.` });
    }

    // Restore available copies per book
    const restoreMap = new Map();
    for (const item of order.items) {
      const key = String(item.book);
      restoreMap.set(key, (restoreMap.get(key) || 0) + item.quantity);
    }
    const entries = [...restoreMap.entries()];
    const results = await Promise.allSettled(
      entries.map(([bookId, qty]) =>
        Book.findByIdAndUpdate(bookId, { $inc: { availableCopies: qty } })
      )
    );
    results.forEach((result, idx) => {
      if (result.status === 'rejected') {
        console.error('Stock restore failed for book', entries[idx][0], result.reason.message);
      }
    });

    res.status(200).json({ order });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  checkout,
  getMyOrders,
  getOrderById,
  getAllOrders,
  markOrderReturned,
};
