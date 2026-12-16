import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest } from '../api/client.js';
import { useCart } from '../context/CartContext.jsx';

export default function BookDetailPage() {
  const { id } = useParams();
  const { addItem, rentalFeePerBook, rentalDurationDays } = useCart();

  const [book, setBook] = useState(null);
  const [selectedFormat, setSelectedFormat] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState({ type: '', message: '' });
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setFeedback({ type: '', message: '' });

    apiRequest(`/books/${id}`)
      .then((data) => {
        if (!active) return;
        setBook(data.book);
        setSelectedFormat((data.book.formats && data.book.formats[0]) || 'Paperback');
        setQuantity(1);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  async function handleAddToCart(e) {
    e.preventDefault();
    if (!book) return;

    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      setFeedback({ type: 'error', message: 'Quantity must be a positive whole number.' });
      return;
    }

    setAdding(true);
    setFeedback({ type: '', message: '' });
    try {
      await addItem(book, selectedFormat, qty);
      setFeedback({
        type: 'success',
        message: `Added ${qty} × "${book.title}" (${selectedFormat}) to your rental cart.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setAdding(false);
    }
  }

  if (loading) {
    return <div className="panel">Loading book details...</div>;
  }

  if (error || !book) {
    return (
      <div className="panel">
        <div className="alert alert-error">{error || 'Book not found.'}</div>
        <Link to="/" className="btn">
          Back to Catalog
        </Link>
      </div>
    );
  }

  const isAvailable = book.availableCopies > 0;
  const fee = typeof book.rentalFee === 'number' ? book.rentalFee : rentalFeePerBook;

  return (
    <div>
      <p style={{ marginTop: 0 }}>
        <Link to="/">← Back to Catalog</Link>
      </p>

      <div className="panel">
        <div className="detail-layout">
          <div>
            <img src={book.coverUrl} alt={`Cover of ${book.title}`} className="detail-cover" />
          </div>

          <div>
            <div className="inline-actions" style={{ marginBottom: 10 }}>
              <span className="badge">{book.category}</span>
              <span className={`badge ${isAvailable ? 'badge-available' : 'badge-out'}`}>
                {isAvailable ? `${book.availableCopies} copies available` : 'Out of stock'}
              </span>
            </div>

            <h1 style={{ margin: '0 0 6px' }}>{book.title}</h1>
            <p className="subtitle" style={{ marginTop: 0, marginBottom: 16 }}>
              by {book.author}
            </p>

            <p style={{ marginBottom: 18 }}>{book.description}</p>

            <div className="detail-meta-list">
              <div>
                <span>Rental Fee</span>
                <strong>${fee.toFixed(2)} flat / book</strong>
              </div>
              <div>
                <span>Loan Period</span>
                <strong>{rentalDurationDays} days</strong>
              </div>
              <div>
                <span>Formats</span>
                <strong>{book.formats.join(', ')}</strong>
              </div>
              {book.publishedYear && (
                <div>
                  <span>Published</span>
                  <strong>{book.publishedYear}</strong>
                </div>
              )}
              {book.pages && (
                <div>
                  <span>Pages</span>
                  <strong>{book.pages}</strong>
                </div>
              )}
              {book.isbn && (
                <div>
                  <span>ISBN</span>
                  <strong>{book.isbn}</strong>
                </div>
              )}
            </div>

            {feedback.message && (
              <div className={`alert ${feedback.type === 'error' ? 'alert-error' : 'alert-success'}`}>
                {feedback.message}{' '}
                {feedback.type === 'success' && <Link to="/cart">View cart →</Link>}
              </div>
            )}

            <form className="rent-controls" onSubmit={handleAddToCart}>
              <div className="form-group">
                <label htmlFor="detail-format">Format</label>
                <select
                  id="detail-format"
                  value={selectedFormat}
                  onChange={(e) => setSelectedFormat(e.target.value)}
                  disabled={!isAvailable}
                >
                  {book.formats.map((fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group" style={{ maxWidth: 96 }}>
                <label htmlFor="detail-qty">Quantity</label>
                <input
                  id="detail-qty"
                  type="number"
                  min={1}
                  max={Math.max(book.availableCopies, 1)}
                  value={quantity}
                  disabled={!isAvailable}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              </div>

              <button type="submit" className="btn btn-primary" disabled={!isAvailable || adding}>
                {isAvailable ? (adding ? 'Adding...' : 'Add to Rental Cart') : 'Currently Unavailable'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
