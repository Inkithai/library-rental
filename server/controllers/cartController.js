const Cart = require('../models/Cart');
const Book = require('../models/Book');
const { getRentalFeePerBook, FORMATS } = require('../config/constants');
const { isValidObjectId, parseInteger } = require('../utils/validation');

async function getOrCreateCart(userId) {
  return Cart.findOneAndUpdate(
    { user: userId },
    { $setOnInsert: { user: userId, items: [] } },
    { new: true, upsert: true }
  );
}

async function formatCartResponse(cart, extraWarnings = []) {
  await cart.populate('items.book', 'title author category formats availableCopies coverImageId');
  const unitFee = getRentalFeePerBook();
  const warnings = [...extraWarnings];

  // Clean out references to books that may have been removed from the catalog
  const populatedItems = cart.items.filter((item) => item.book !== null);
  if (populatedItems.length !== cart.items.length) {
    await cart.updateOne({
      $set: {
        items: populatedItems.map((item) => ({
          _id: item._id,
          book: item.book._id,
          format: item.format,
          quantity: item.quantity,
        })),
      },
    });
    warnings.push('One or more books were removed from your cart because they are no longer in the catalog.');
  }

  // Track combined quantity across different formats of the same book
  const qtyByBook = new Map();
  for (const item of populatedItems) {
    const key = String(item.book._id);
    qtyByBook.set(key, (qtyByBook.get(key) || 0) + item.quantity);
  }

  let totalItems = 0;
  let totalFee = 0;

  const items = populatedItems.map((item) => {
    const book = item.book;
    const lineTotal = Number((unitFee * item.quantity).toFixed(2));
    totalItems += item.quantity;
    totalFee = Number((totalFee + lineTotal).toFixed(2));

    const totalForBook = qtyByBook.get(String(book._id)) || item.quantity;
    let availabilityWarning = '';
    if (book.availableCopies === 0) {
      availabilityWarning = `"${book.title}" is currently out of stock.`;
    } else if (totalForBook > book.availableCopies) {
      availabilityWarning = `Only ${book.availableCopies} total copy/copies of "${book.title}" available (you have ${totalForBook} in cart).`;
    }

    return {
      _id: item._id,
      bookId: book._id,
      title: book.title,
      author: book.author,
      category: book.category,
      availableFormats: book.formats,
      availableCopies: book.availableCopies,
      coverUrl: book.toJSON().coverUrl,
      format: item.format,
      quantity: item.quantity,
      unitFee,
      lineTotal,
      availabilityWarning,
    };
  });

  return {
    id: cart._id,
    items,
    rentalFeePerBook: unitFee,
    totalItems,
    totalFee,
    warnings,
  };
}

function getCombinedQtyInCart(cart, bookId, excludeItemId = null) {
  return cart.items.reduce((sum, item) => {
    if (excludeItemId && String(item._id) === String(excludeItemId)) return sum;
    if (String(item.book) === String(bookId)) return sum + item.quantity;
    return sum;
  }, 0);
}

async function getCart(req, res, next) {
  try {
    const cart = await getOrCreateCart(req.user._id);
    const payload = await formatCartResponse(cart);
    res.status(200).json({ cart: payload });
  } catch (err) {
    next(err);
  }
}

async function addToCart(req, res, next) {
  try {
    const { bookId, format, quantity = 1 } = req.body || {};

    if (!isValidObjectId(bookId)) {
      return res.status(400).json({ message: 'Valid bookId is required.' });
    }
    const qtyResult = parseInteger(quantity, 'Quantity', { min: 1 });
    if (qtyResult.error) {
      return res.status(400).json({ message: qtyResult.error });
    }
    const qty = qtyResult.value;

    const book = await Book.findById(bookId);
    if (!book) {
      return res.status(404).json({ message: 'Book not found.' });
    }
    if (book.availableCopies < 1) {
      return res.status(400).json({ message: `"${book.title}" is currently out of stock.` });
    }

    const chosenFormat = format ? String(format).trim() : book.formats[0];
    if (!FORMATS.includes(chosenFormat) || !book.formats.includes(chosenFormat)) {
      return res.status(400).json({
        message: `Format "${chosenFormat}" is not available for "${book.title}". Choose from: ${book.formats.join(', ')}`,
      });
    }

    const cart = await getOrCreateCart(req.user._id);
    const currentTotalForBook = getCombinedQtyInCart(cart, book._id);
    if (currentTotalForBook + qty > book.availableCopies) {
      const remaining = Math.max(book.availableCopies - currentTotalForBook, 0);
      return res.status(400).json({
        message: `Cannot add ${qty} more copy/copies. Only ${remaining} remaining of "${book.title}" (${book.availableCopies} total in stock).`,
      });
    }

    const existingItem = cart.items.find(
      (item) => String(item.book) === String(book._id) && item.format === chosenFormat
    );
    if (existingItem) {
      existingItem.quantity += qty;
    } else {
      cart.items.push({ book: book._id, format: chosenFormat, quantity: qty });
    }

    await cart.save();
    const payload = await formatCartResponse(cart);
    res.status(200).json({ cart: payload });
  } catch (err) {
    next(err);
  }
}

async function updateCartItem(req, res, next) {
  try {
    const { itemId } = req.params;
    const rawQty = req.body ? req.body.quantity : undefined;
    const qty =
      rawQty === '' || rawQty === null || rawQty === undefined || typeof rawQty === 'boolean'
        ? NaN
        : Number(rawQty);

    if (!isValidObjectId(itemId)) {
      return res.status(400).json({ message: 'Invalid cart item ID.' });
    }
    if (!Number.isInteger(qty)) {
      return res.status(400).json({ message: 'Quantity must be an integer.' });
    }

    const cart = await getOrCreateCart(req.user._id);
    const item = cart.items.id(itemId);
    if (!item) {
      return res.status(404).json({ message: 'Cart item not found.' });
    }

    if (qty <= 0) {
      cart.items.pull(itemId);
      await cart.save();
      const payload = await formatCartResponse(cart);
      return res.status(200).json({ cart: payload });
    }

    const book = await Book.findById(item.book);
    if (!book) {
      cart.items.pull(itemId);
      await cart.save();
      const payload = await formatCartResponse(cart, ['That book is no longer available and was removed.']);
      return res.status(200).json({ cart: payload });
    }

    const otherQtyForBook = getCombinedQtyInCart(cart, book._id, itemId);
    if (otherQtyForBook + qty > book.availableCopies) {
      return res.status(400).json({
        message: `Only ${book.availableCopies} total copy/copies available for "${book.title}".`,
      });
    }

    item.quantity = qty;
    await cart.save();
    const payload = await formatCartResponse(cart);
    res.status(200).json({ cart: payload });
  } catch (err) {
    next(err);
  }
}

async function removeCartItem(req, res, next) {
  try {
    const { itemId } = req.params;
    if (!isValidObjectId(itemId)) {
      return res.status(400).json({ message: 'Invalid cart item ID.' });
    }

    const cart = await getOrCreateCart(req.user._id);
    const item = cart.items.id(itemId);
    if (!item) {
      return res.status(404).json({ message: 'Cart item not found.' });
    }

    cart.items.pull(itemId);
    await cart.save();
    const payload = await formatCartResponse(cart);
    res.status(200).json({ cart: payload });
  } catch (err) {
    next(err);
  }
}

async function clearCart(req, res, next) {
  try {
    const cart = await getOrCreateCart(req.user._id);
    cart.items = [];
    await cart.save();
    const payload = await formatCartResponse(cart);
    res.status(200).json({ cart: payload });
  } catch (err) {
    next(err);
  }
}

async function mergeGuestCart(req, res, next) {
  try {
    const guestItems = Array.isArray(req.body && req.body.items) ? req.body.items : [];
    const cart = await getOrCreateCart(req.user._id);
    const warnings = [];

    const validBookIds = [
      ...new Set(guestItems.filter((raw) => raw && isValidObjectId(raw.bookId)).map((raw) => raw.bookId)),
    ];
    const books = validBookIds.length > 0 ? await Book.find({ _id: { $in: validBookIds } }) : [];
    const booksById = new Map(books.map((book) => [String(book._id), book]));

    for (const raw of guestItems) {
      if (!raw || !isValidObjectId(raw.bookId)) continue;
      const qtyResult = parseInteger(raw.quantity ?? 1, 'Quantity', { min: 1 });
      const requestedQty = qtyResult.error ? 1 : qtyResult.value;

      const book = booksById.get(raw.bookId);
      if (!book) {
        warnings.push('Skipped a book from your guest cart because it is no longer in the catalog.');
        continue;
      }

      if (book.availableCopies < 1) {
        warnings.push(`"${book.title}" is out of stock and was not added.`);
        continue;
      }

      const format = book.formats.includes(raw.format) ? raw.format : book.formats[0];
      const existingQtyForBook = getCombinedQtyInCart(cart, book._id);
      const allowedQty = Math.max(book.availableCopies - existingQtyForBook, 0);

      if (allowedQty === 0) {
        warnings.push(`Skipped "${book.title}" because your cart already holds all available copies.`);
        continue;
      }

      const qtyToAdd = Math.min(requestedQty, allowedQty);
      if (qtyToAdd < requestedQty) {
        warnings.push(`Adjusted "${book.title}" (${format}) quantity to fit available stock (${book.availableCopies} copies).`);
      }

      const existingItem = cart.items.find(
        (item) => String(item.book) === String(book._id) && item.format === format
      );
      if (existingItem) {
        existingItem.quantity += qtyToAdd;
      } else {
        cart.items.push({ book: book._id, format, quantity: qtyToAdd });
      }
    }

    await cart.save();
    const payload = await formatCartResponse(cart, warnings);
    res.status(200).json({ cart: payload });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getCart,
  addToCart,
  updateCartItem,
  removeCartItem,
  clearCart,
  mergeGuestCart,
};
