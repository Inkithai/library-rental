import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useCart } from '../context/CartContext.jsx';

export default function CartPage() {
  const { user } = useAuth();
  const {
    cart,
    loading,
    rentalFeePerBook,
    rentalDurationDays,
    updateItemQuantity,
    removeItem,
    clearCart,
  } = useCart();
  const navigate = useNavigate();

  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  async function handleQtyChange(itemId, nextQty) {
    setError('');
    setBusyId(itemId);
    try {
      await updateItemQuantity(itemId, nextQty);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleRemove(itemId) {
    setError('');
    setBusyId(itemId);
    try {
      await removeItem(itemId);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleClear() {
    setError('');
    setBusyId('__all__');
    try {
      await clearCart();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  }

  function handleCheckoutClick() {
    if (!user) {
      navigate('/login?redirect=/checkout');
    } else {
      navigate('/checkout');
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Rental Cart</h1>
          <p className="subtitle">
            Flat rental fee of ${rentalFeePerBook.toFixed(2)} per book for {rentalDurationDays} days.
          </p>
        </div>
        {cart.items.length > 0 && (
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={busyId === '__all__'}
            onClick={handleClear}
          >
            Clear Cart
          </button>
        )}
      </div>

      {!user && (
        <div className="alert alert-info">
          You are browsing as a guest. You can add and edit cart items now; when you proceed to
          checkout, we will ask you to log in or register so your cart is saved to your account.
        </div>
      )}

      {cart.warnings && cart.warnings.length > 0 && (
        <div className="alert alert-warn">
          {cart.warnings.map((w, idx) => (
            <div key={idx}>{w}</div>
          ))}
        </div>
      )}

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <div className="panel">Loading your cart...</div>
      ) : cart.items.length === 0 ? (
        <div className="panel empty-state">
          <p>Your rental cart is empty.</p>
          <Link to="/" className="btn btn-primary">
            Browse Books
          </Link>
        </div>
      ) : (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Book</th>
                  <th>Format</th>
                  <th>Fee</th>
                  <th>Quantity</th>
                  <th>Subtotal</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {cart.items.map((item) => (
                  <tr key={item._id}>
                    <td>
                      <div className="cart-book-cell">
                        <img
                          src={item.coverUrl}
                          alt={item.title}
                          className="thumb-cover"
                        />
                        <div>
                          <Link to={`/books/${item.bookId}`}>
                            <strong>{item.title}</strong>
                          </Link>
                          <div style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>
                            {item.author}
                          </div>
                          {item.availabilityWarning && (
                            <div style={{ fontSize: '0.8rem', color: 'var(--danger)' }}>
                              {item.availabilityWarning}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td>{item.format}</td>
                    <td>${item.unitFee.toFixed(2)}</td>
                    <td>
                      <div className="qty-controls">
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busyId === item._id}
                          onClick={() => handleQtyChange(item._id, item.quantity - 1)}
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={Math.max(item.availableCopies || 99, 1)}
                          value={item.quantity}
                          disabled={busyId === item._id}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            if (!Number.isNaN(val) && val >= 1) handleQtyChange(item._id, val);
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busyId === item._id}
                          onClick={() => handleQtyChange(item._id, item.quantity + 1)}
                        >
                          +
                        </button>
                      </div>
                    </td>
                    <td>
                      <strong>${item.lineTotal.toFixed(2)}</strong>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={busyId === item._id}
                        onClick={() => handleRemove(item._id)}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="summary-row">
            <div>
              <Link to="/">← Continue browsing</Link>
            </div>
            <div className="summary-total">
              <div style={{ fontSize: '0.9rem', color: 'var(--muted)' }}>
                Total items: {cart.totalItems}
              </div>
              <div className="total-amount">Total Rental Fee: ${cart.totalFee.toFixed(2)}</div>
              <div style={{ marginTop: 10 }}>
                <button type="button" className="btn btn-primary" onClick={handleCheckoutClick}>
                  {user ? 'Proceed to Checkout' : 'Log in to Checkout'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
