import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatDate } from '../utils/helpers.js';

export default function OrdersPage() {
  const { user } = useAuth();
  const isAdmin = user && user.role === 'admin';

  const [tab, setTab] = useState('mine');
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyOrderId, setBusyOrderId] = useState('');
  const requestIdRef = useRef(0);

  const loadOrders = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError('');
    try {
      const endpoint = tab === 'all' && isAdmin ? '/orders/admin/all' : '/orders';
      const data = await apiRequest(endpoint);
      if (requestId === requestIdRef.current) {
        setOrders(data.orders || []);
      }
    } catch (err) {
      if (requestId === requestIdRef.current) {
        setError(err.message);
      }
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [tab, isAdmin]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  async function handleMarkReturned(orderId) {
    setBusyOrderId(orderId);
    setError('');
    try {
      await apiRequest(`/orders/${orderId}/return`, { method: 'PATCH' });
      await loadOrders();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyOrderId('');
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>{tab === 'all' ? 'All Rental Orders' : 'My Rental Orders'}</h1>
          <p className="subtitle">Track borrowed books, rental dates, and due dates.</p>
        </div>
      </div>

      {isAdmin && (
        <div className="tabs">
          <button
            type="button"
            className={`btn btn-sm ${tab === 'mine' ? 'btn-primary' : ''}`}
            onClick={() => setTab('mine')}
          >
            My Orders
          </button>
          <button
            type="button"
            className={`btn btn-sm ${tab === 'all' ? 'btn-primary' : ''}`}
            onClick={() => setTab('all')}
          >
            All Users' Orders
          </button>
        </div>
      )}

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <div className="panel">Loading orders...</div>
      ) : orders.length === 0 ? (
        <div className="panel empty-state">
          <p>No rental orders found yet.</p>
          <Link to="/" className="btn btn-primary">
            Browse Books
          </Link>
        </div>
      ) : (
        orders.map((order) => (
          <section key={order._id} className="panel">
            <div className="order-card-header">
              <div>
                <strong>Order {order.orderNumber}</strong>{' '}
                <span
                  className={`badge ${order.status === 'Returned' ? 'badge-available' : 'badge-active'}`}
                >
                  {order.status}
                </span>
                <div className="order-meta">
                  <span>Rented: {formatDate(order.orderDate, 'short')}</span>
                  <span>Due: {formatDate(order.dueDate, 'short')}</span>
                  {order.emailSent && <span>Confirmation email sent</span>}
                  {tab === 'all' && order.user && (
                    <span>
                      Borrower: {order.user.name} ({order.user.email})
                    </span>
                  )}
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>
                  ${Number(order.totalRentalFee).toFixed(2)}
                </div>
                {isAdmin && order.status === 'Active' && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ marginTop: 6 }}
                    disabled={busyOrderId === order._id}
                    onClick={() => handleMarkReturned(order._id)}
                  >
                    {busyOrderId === order._id ? 'Updating...' : 'Mark Returned'}
                  </button>
                )}
              </div>
            </div>

            <div className="table-wrap">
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
                  {order.items.map((item, idx) => (
                    <tr key={`${order._id}-${item.book}-${idx}`}>
                      <td>
                        <Link to={`/books/${item.book}`}>
                          <strong>{item.title}</strong>
                        </Link>
                        <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                          {item.author}
                        </div>
                      </td>
                      <td>{item.format}</td>
                      <td>{item.quantity}</td>
                      <td>${Number(item.unitFee).toFixed(2)}</td>
                      <td>${Number(item.lineTotal).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))
      )}
    </div>
  );
}
