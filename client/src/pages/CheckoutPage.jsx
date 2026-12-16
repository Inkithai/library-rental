import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useCart } from '../context/CartContext.jsx';
import { formatDate } from '../utils/helpers.js';

export default function CheckoutPage() {
  const { user } = useAuth();
  const { cart, loading: cartLoading, rentalDurationDays, refreshCart } = useCart();

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState(null);

  const estimatedDueDate = new Date(Date.now() + rentalDurationDays * 24 * 60 * 60 * 1000);

  async function handleConfirmOrder() {
    setSubmitting(true);
    setError('');
    try {
      const data = await apiRequest('/orders/checkout', { method: 'POST' });
      setConfirmation(data);
      await refreshCart();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (confirmation) {
    const { order, emailStatus } = confirmation;
    return (
      <div>
        <div className="page-header">
          <h1>Order Confirmed</h1>
        </div>

        <div className="panel">
          <div className="alert alert-success">
            Your rental order has been saved! Return all books by{' '}
            <strong>{formatDate(order.dueDate)}</strong>.
          </div>

          <div className="detail-meta-list">
            <div>
              <span>Order ID</span>
              <strong>{order.orderNumber}</strong>
            </div>
            <div>
              <span>Database ID</span>
              <strong style={{ fontSize: '0.82rem', wordBreak: 'break-all' }}>{order._id}</strong>
            </div>
            <div>
              <span>Rental Date</span>
              <strong>{formatDate(order.orderDate)}</strong>
            </div>
            <div>
              <span>Due Date</span>
              <strong>{formatDate(order.dueDate)}</strong>
            </div>
            <div>
              <span>Total Rental Fee</span>
              <strong>${Number(order.totalRentalFee).toFixed(2)}</strong>
            </div>
          </div>

          {emailStatus && emailStatus.sent ? (
            <div className="alert alert-info">
              Confirmation email sent to <strong>{user.email}</strong> via{' '}
              <code>{emailStatus.mode}</code>.
              {emailStatus.previewUrl && (
                <>
                  {' '}
                  <a href={emailStatus.previewUrl} target="_blank" rel="noreferrer">
                    View email preview
                  </a>
                </>
              )}
              {emailStatus.savedFilePath && (
                <div>
                  Saved locally at <code>server/{emailStatus.savedFilePath}</code> (no SMTP
                  configured in this dev environment).
                </div>
              )}
            </div>
          ) : (
            <div className="alert alert-warn">
              Order was placed, but the confirmation email could not be sent
              {emailStatus && emailStatus.error ? `: ${emailStatus.error}` : '.'}
            </div>
          )}

          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table>
              <thead>
                <tr>
                  <th>Book</th>
                  <th>Format</th>
                  <th>Qty</th>
                  <th>Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((item, idx) => (
                  <tr key={`${item.book}-${item.format}-${idx}`}>
                    <td>
                      <strong>{item.title}</strong>
                      <div style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>
                        {item.author}
                      </div>
                    </td>
                    <td>{item.format}</td>
                    <td>{item.quantity}</td>
                    <td>${Number(item.lineTotal).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="summary-row">
            <Link to="/" className="btn">
              Back to Catalog
            </Link>
            <Link to="/orders" className="btn btn-primary">
              View My Orders
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Checkout</h1>
          <p className="subtitle">Mock checkout (no real payment is processed).</p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {cartLoading ? (
        <div className="panel">Loading your cart...</div>
      ) : cart.items.length === 0 ? (
        <div className="panel empty-state">
          <p>Your cart is empty. Add at least one book before checking out.</p>
          <Link to="/" className="btn btn-primary">
            Browse Books
          </Link>
        </div>
      ) : (
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Borrower Details</h3>
          <p style={{ marginTop: 0, fontSize: '0.94rem' }}>
            <strong>{user.name}</strong> ({user.email})
          </p>
          <p style={{ fontSize: '0.9rem', color: 'var(--muted)' }}>
            Rental date: <strong>{formatDate(new Date())}</strong> &nbsp;|&nbsp; Due date:{' '}
            <strong>{formatDate(estimatedDueDate)}</strong> ({rentalDurationDays} days)
          </p>

          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table>
              <thead>
                <tr>
                  <th>Book</th>
                  <th>Format</th>
                  <th>Qty</th>
                  <th>Fee</th>
                  <th>Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {cart.items.map((item) => (
                  <tr key={item._id}>
                    <td>
                      <strong>{item.title}</strong>
                      <div style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>
                        {item.author}
                      </div>
                    </td>
                    <td>{item.format}</td>
                    <td>{item.quantity}</td>
                    <td>${item.unitFee.toFixed(2)}</td>
                    <td>${item.lineTotal.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="alert alert-info" style={{ marginTop: 16, marginBottom: 0 }}>
            By confirming, your rental order will be saved in MongoDB and a confirmation email will
            be sent to <strong>{user.email}</strong> via Nodemailer.
          </div>

          <div className="summary-row">
            <Link to="/cart" className="btn">
              ← Back to Cart
            </Link>
            <div className="summary-total">
              <div className="total-amount" style={{ marginBottom: 8 }}>
                Total Rental Fee: ${cart.totalFee.toFixed(2)}
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submitting}
                onClick={handleConfirmOrder}
              >
                {submitting ? 'Processing Order...' : 'Confirm Rental Order'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
