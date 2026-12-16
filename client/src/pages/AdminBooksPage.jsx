import React, { useEffect, useState, useRef } from 'react';
import { apiRequest } from '../api/client.js';
import { CATEGORIES, FORMATS } from '../utils/helpers.js';

const EMPTY_FORM = {
  title: '',
  author: '',
  description: '',
  category: 'Fiction',
  formats: ['Paperback'],
  availableCopies: '3',
  isbn: '',
  publishedYear: '',
  pages: '',
};

export default function AdminBooksPage() {
  const [books, setBooks] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [coverFile, setCoverFile] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const fileInputRef = useRef(null);

  async function fetchAllBooks() {
    setLoading(true);
    try {
      const data = await apiRequest('/books?limit=50&sort=title_asc');
      setBooks(data.books || []);
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchAllBooks();
  }, []);

  function toggleFormat(fmt) {
    setForm((prev) => {
      const exists = prev.formats.includes(fmt);
      const next = exists ? prev.formats.filter((f) => f !== fmt) : [...prev.formats, fmt];
      return { ...prev, formats: next };
    });
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setCoverFile(null);
    setEditingId(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function startEdit(book) {
    setEditingId(book._id);
    setForm({
      title: book.title,
      author: book.author,
      description: book.description,
      category: book.category,
      formats: book.formats || ['Paperback'],
      availableCopies: String(book.availableCopies),
      isbn: book.isbn || '',
      publishedYear: book.publishedYear || '',
      pages: book.pages || '',
    });
    setCoverFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setMessage({ type: '', text: '' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setMessage({ type: '', text: '' });

    if (form.formats.length === 0) {
      setMessage({ type: 'error', text: 'Select at least one format.' });
      return;
    }
    const copies = form.availableCopies === '' ? NaN : Number(form.availableCopies);
    if (!Number.isInteger(copies) || copies < 0) {
      setMessage({ type: 'error', text: 'Available copies must be a non-negative whole number.' });
      return;
    }
    if (!editingId && !coverFile) {
      setMessage({ type: 'error', text: 'Please select a cover image file (JPEG, PNG, or WebP).' });
      return;
    }

    const fd = new FormData();
    fd.append('title', form.title.trim());
    fd.append('author', form.author.trim());
    fd.append('description', form.description.trim());
    fd.append('category', form.category);
    fd.append('formats', JSON.stringify(form.formats));
    fd.append('availableCopies', String(copies));
    fd.append('isbn', form.isbn.trim());
    fd.append('publishedYear', form.publishedYear === '' ? '' : String(form.publishedYear));
    fd.append('pages', form.pages === '' ? '' : String(form.pages));
    if (coverFile) fd.append('cover', coverFile);

    setSaving(true);
    try {
      if (editingId) {
        await apiRequest(`/books/${editingId}`, {
          method: 'PUT',
          body: fd,
          isFormData: true,
        });
        setMessage({ type: 'success', text: 'Book updated successfully.' });
      } else {
        await apiRequest('/books', {
          method: 'POST',
          body: fd,
          isFormData: true,
        });
        setMessage({ type: 'success', text: 'Book added and cover stored in MongoDB GridFS.' });
      }
      resetForm();
      await fetchAllBooks();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(book) {
    const ok = window.confirm(`Delete "${book.title}" and its GridFS cover image?`);
    if (!ok) return;

    setMessage({ type: '', text: '' });
    try {
      await apiRequest(`/books/${book._id}`, { method: 'DELETE' });
      if (editingId === book._id) resetForm();
      setMessage({ type: 'success', text: `Deleted "${book.title}".` });
      await fetchAllBooks();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Manage Books</h1>
          <p className="subtitle">
            Upload book covers via Multer directly into MongoDB GridFS.
          </p>
        </div>
      </div>

      {message.text && (
        <div className={`alert ${message.type === 'error' ? 'alert-error' : 'alert-success'}`}>
          {message.text}
        </div>
      )}

      <div className="admin-grid">
        <section className="panel">
          <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>
            {editingId ? 'Edit Book' : 'Add New Book'}
          </h2>

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="book-title">Title</label>
              <input
                id="book-title"
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </div>

            <div className="form-group">
              <label htmlFor="book-author">Author</label>
              <input
                id="book-author"
                type="text"
                required
                value={form.author}
                onChange={(e) => setForm({ ...form, author: e.target.value })}
              />
            </div>

            <div className="form-group">
              <label htmlFor="book-description">Description</label>
              <textarea
                id="book-description"
                required
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>

            <div className="form-row-2">
              <div className="form-group">
                <label htmlFor="book-category">Category</label>
                <select
                  id="book-category"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label htmlFor="book-copies">Available Copies</label>
                <input
                  id="book-copies"
                  type="number"
                  min={0}
                  required
                  value={form.availableCopies}
                  onChange={(e) => setForm({ ...form, availableCopies: e.target.value })}
                />
              </div>
            </div>

            <div className="form-group">
              <label>Formats</label>
              <div className="checkbox-row">
                {FORMATS.map((fmt) => (
                  <label key={fmt}>
                    <input
                      type="checkbox"
                      checked={form.formats.includes(fmt)}
                      onChange={() => toggleFormat(fmt)}
                    />
                    {fmt}
                  </label>
                ))}
              </div>
            </div>

            <div className="form-row-2">
              <div className="form-group">
                <label htmlFor="book-year">Published Year</label>
                <input
                  id="book-year"
                  type="number"
                  placeholder="2024"
                  value={form.publishedYear}
                  onChange={(e) => setForm({ ...form, publishedYear: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label htmlFor="book-pages">Pages</label>
                <input
                  id="book-pages"
                  type="number"
                  min={1}
                  placeholder="320"
                  value={form.pages}
                  onChange={(e) => setForm({ ...form, pages: e.target.value })}
                />
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="book-isbn">ISBN (optional)</label>
              <input
                id="book-isbn"
                type="text"
                value={form.isbn}
                onChange={(e) => setForm({ ...form, isbn: e.target.value })}
              />
            </div>

            <div className="form-group">
              <label htmlFor="book-cover">
                Cover Image {editingId ? '(leave blank to keep current)' : '(JPEG/PNG/WebP, max 5MB)'}
              </label>
              <input
                ref={fileInputRef}
                id="book-cover"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setCoverFile(e.target.files ? e.target.files[0] : null)}
              />
            </div>

            <div className="inline-actions">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : editingId ? 'Update Book' : 'Add Book'}
              </button>
              {editingId && (
                <button type="button" className="btn" onClick={resetForm}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        </section>

        <section className="panel">
          <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>Catalog ({books.length} books)</h2>
          {loading ? (
            <p>Loading books...</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Cover</th>
                    <th>Title</th>
                    <th>Category</th>
                    <th>Formats</th>
                    <th>Copies</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {books.map((book) => (
                    <tr key={book._id}>
                      <td>
                        <img
                          src={book.coverUrl}
                          alt={book.title}
                          className="thumb-cover"
                        />
                      </td>
                      <td>
                        <strong>{book.title}</strong>
                        <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                          {book.author}
                        </div>
                      </td>
                      <td>{book.category}</td>
                      <td style={{ fontSize: '0.82rem' }}>{book.formats.join(', ')}</td>
                      <td>{book.availableCopies}</td>
                      <td className="actions-cell">
                        <div className="inline-actions">
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => startEdit(book)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDelete(book)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
