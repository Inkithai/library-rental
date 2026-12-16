import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';
import { useAuth } from './AuthContext.jsx';

const GUEST_CART_KEY = 'guest_rental_cart';
const DEFAULT_RENTAL_FEE = 4.0;

const CartContext = createContext(null);

function readGuestCart() {
  try {
    const raw = localStorage.getItem(GUEST_CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeGuestCart(items) {
  try {
    if (items.length === 0) {
      localStorage.removeItem(GUEST_CART_KEY);
    } else {
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items));
    }
  } catch {
    // ignore storage errors
  }
}

function buildGuestCartSummary(items, feePerBook) {
  const qtyByBook = new Map();
  for (const item of items) {
    qtyByBook.set(item.bookId, (qtyByBook.get(item.bookId) || 0) + item.quantity);
  }

  let totalItems = 0;
  let totalFee = 0;

  const formatted = items.map((item) => {
    const lineTotal = Number((feePerBook * item.quantity).toFixed(2));
    totalItems += item.quantity;
    totalFee = Number((totalFee + lineTotal).toFixed(2));
    const totalForBook = qtyByBook.get(item.bookId) || item.quantity;
    let availabilityWarning = '';
    if (item.availableCopies !== undefined) {
      if (item.availableCopies === 0) {
        availabilityWarning = `"${item.title}" is currently out of stock.`;
      } else if (totalForBook > item.availableCopies) {
        availabilityWarning = `Only ${item.availableCopies} total copy/copies of "${item.title}" available.`;
      }
    }

    return {
      ...item,
      _id: `${item.bookId}::${item.format}`,
      unitFee: feePerBook,
      lineTotal,
      availabilityWarning,
    };
  });

  return {
    items: formatted,
    rentalFeePerBook: feePerBook,
    totalItems,
    totalFee,
    warnings: [],
  };
}

export function CartProvider({ children }) {
  const { user, loading: authLoading } = useAuth();
  const [rentalFeePerBook, setRentalFeePerBook] = useState(DEFAULT_RENTAL_FEE);
  const [rentalDurationDays, setRentalDurationDays] = useState(14);
  const [cart, setCart] = useState({
    items: [],
    rentalFeePerBook: DEFAULT_RENTAL_FEE,
    totalItems: 0,
    totalFee: 0,
    warnings: [],
  });
  const [loading, setLoading] = useState(false);
  const [syncedUserId, setSyncedUserId] = useState(null);

  useEffect(() => {
    let active = true;
    apiRequest('/books/meta')
      .then((meta) => {
        if (!active) return;
        if (typeof meta.rentalFeePerBook === 'number') {
          setRentalFeePerBook(meta.rentalFeePerBook);
        }
        if (typeof meta.rentalDurationDays === 'number') {
          setRentalDurationDays(meta.rentalDurationDays);
        }
      })
      .catch(() => {
        // fallback defaults already set
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (authLoading || user) return;
    setCart(buildGuestCartSummary(readGuestCart(), rentalFeePerBook));
  }, [rentalFeePerBook, authLoading, user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setSyncedUserId(null);
      return;
    }

    let active = true;

    async function sync() {
      setLoading(true);
      try {
        const guestItems = readGuestCart();
        let data;
        if (guestItems.length > 0) {
          data = await apiRequest('/cart/merge', {
            method: 'POST',
            body: {
              items: guestItems.map((i) => ({
                bookId: i.bookId,
                format: i.format,
                quantity: i.quantity,
              })),
            },
          });
          writeGuestCart([]);
        } else {
          data = await apiRequest('/cart');
        }
        if (active) {
          setCart(data.cart);
          setSyncedUserId(user.id);
        }
      } catch (err) {
        console.error('Failed to load/merge cart:', err.message);
        if (active) {
          setSyncedUserId(user.id);
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    sync();
    return () => {
      active = false;
    };
  }, [user, authLoading]);

  function commitGuestCart(items) {
    writeGuestCart(items);
    const summary = buildGuestCartSummary(items, rentalFeePerBook);
    setCart(summary);
    return summary;
  }

  async function refreshCart() {
    if (!user) {
      setCart(buildGuestCartSummary(readGuestCart(), rentalFeePerBook));
      return;
    }

    setLoading(true);
    try {
      const data = await apiRequest('/cart');
      setCart(data.cart);
    } finally {
      setLoading(false);
    }
  }

  async function addItem(book, format, quantity = 1) {
    const qty = Math.max(parseInt(quantity, 10) || 1, 1);
    const chosenFormat = format || (book.formats && book.formats[0]) || 'Paperback';

    if (user) {
      const data = await apiRequest('/cart/items', {
        method: 'POST',
        body: { bookId: book._id, format: chosenFormat, quantity: qty },
      });
      setCart(data.cart);
      return data.cart;
    }

    if (book.availableCopies < 1) {
      throw new Error(`"${book.title}" is currently out of stock.`);
    }

    const items = readGuestCart();
    const totalForBook = items.reduce(
      (sum, item) => (item.bookId === book._id ? sum + item.quantity : sum),
      0
    );
    if (totalForBook + qty > book.availableCopies) {
      const remaining = Math.max(book.availableCopies - totalForBook, 0);
      throw new Error(
        `Cannot add ${qty} more copy/copies. Only ${remaining} remaining of "${book.title}".`
      );
    }

    const existing = items.find(
      (item) => item.bookId === book._id && item.format === chosenFormat
    );
    if (existing) {
      existing.quantity += qty;
      existing.availableCopies = book.availableCopies;
    } else {
      items.push({
        bookId: book._id,
        title: book.title,
        author: book.author,
        category: book.category,
        coverUrl: book.coverUrl || `/api/books/${book._id}/cover`,
        availableCopies: book.availableCopies,
        availableFormats: book.formats,
        format: chosenFormat,
        quantity: qty,
      });
    }

    return commitGuestCart(items);
  }

  async function updateItemQuantity(itemId, quantity) {
    const qty = parseInt(quantity, 10);
    if (Number.isNaN(qty)) return;

    if (user) {
      const data = await apiRequest(`/cart/items/${itemId}`, {
        method: 'PATCH',
        body: { quantity: qty },
      });
      setCart(data.cart);
      return data.cart;
    }

    const items = readGuestCart();
    const idx = items.findIndex((item) => `${item.bookId}::${item.format}` === itemId);
    if (idx === -1) return;

    if (qty <= 0) {
      items.splice(idx, 1);
    } else {
      const target = items[idx];
      const otherQty = items.reduce(
        (sum, item, i) =>
          i !== idx && item.bookId === target.bookId ? sum + item.quantity : sum,
        0
      );
      if (target.availableCopies !== undefined && otherQty + qty > target.availableCopies) {
        throw new Error(
          `Only ${target.availableCopies} total copy/copies available for "${target.title}".`
        );
      }
      items[idx].quantity = qty;
    }

    return commitGuestCart(items);
  }

  async function removeItem(itemId) {
    if (user) {
      const data = await apiRequest(`/cart/items/${itemId}`, {
        method: 'DELETE',
      });
      setCart(data.cart);
      return data.cart;
    }

    const items = readGuestCart().filter(
      (item) => `${item.bookId}::${item.format}` !== itemId
    );
    return commitGuestCart(items);
  }

  async function clearCart() {
    if (user) {
      const data = await apiRequest('/cart', { method: 'DELETE' });
      setCart(data.cart);
      return data.cart;
    }

    return commitGuestCart([]);
  }

  const isSyncing = loading || authLoading || Boolean(user && syncedUserId !== user.id);

  return (
    <CartContext.Provider
      value={{
        cart,
        loading: isSyncing,
        rentalFeePerBook,
        rentalDurationDays,
        refreshCart,
        addItem,
        updateItemQuantity,
        removeItem,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
