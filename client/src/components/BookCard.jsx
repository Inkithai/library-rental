import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCart } from '../context/CartContext.jsx';

export default function BookCard({ book }) {
  const { addItem, rentalFeePerBook } = useCart();
  const [selectedFormat, setSelectedFormat] = useState(
    (book.formats && book.formats[0]) || 'Paperback'
  );
  const [status, setStatus] = useState({ type: '', message: '' });
  const [adding, setAdding] = useState(false);

  const isAvailable = book.availableCopies > 0;
  const fee = typeof book.rentalFee === 'number' ? book.rentalFee : rentalFeePerBook;

  async function handleQuickAdd() {
    setAdding(true);
    setStatus({ type: '', message: '' });
    try {
      await addItem(book, selectedFormat, 1);
      setStatus({ type: 'success', message: `Added (${selectedFormat})` });
    } catch (err) {
      setStatus({ type: 'error', message: err.message });
    } finally {
      setAdding(false);
    }
  }

  return (
    <article className="book-card">
      <Link to={`/books/${book._id}`} className="book-cover-link">
        <img src={book.coverUrl} alt={`Cover of ${book.title}`} className="book-cover" />
      </Link>

      <div className="book-card-body">
        <div className="book-card-top">
          <span className="badge">{book.category}</span>
          <span className={`badge ${isAvailable ? 'badge-available' : 'badge-out'}`}>
            {isAvailable ? `${book.availableCopies} left` : 'Out of stock'}
          </span>
        </div>

        <h3 className="book-title">
          <Link to={`/books/${book._id}`}>{book.title}</Link>
        </h3>
        <p className="book-author">{book.author}</p>
        <p className="book-formats">Formats: {book.formats.join(', ')}</p>

        <div className="book-card-actions">
          {book.formats.length > 1 && isAvailable && (
            <select
              aria-label={`Select format for ${book.title}`}
              value={selectedFormat}
              onChange={(e) => setSelectedFormat(e.target.value)}
              style={{ padding: '4px 6px', fontSize: '0.82rem' }}
            >
              {book.formats.map((fmt) => (
                <option key={fmt} value={fmt}>
                  {fmt}
                </option>
              ))}
            </select>
          )}

          {status.message && (
            <div
              style={{
                fontSize: '0.78rem',
                color: status.type === 'error' ? 'var(--danger)' : 'var(--success)',
              }}
            >
              {status.message}
            </div>
          )}

          <div className="book-card-footer">
            <strong>${fee.toFixed(2)}</strong>
            <div className="inline-actions">
              <Link to={`/books/${book._id}`} className="btn btn-sm">
                Details
              </Link>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!isAvailable || adding}
                onClick={handleQuickAdd}
              >
                {adding ? '...' : 'Add'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
