import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiRequest } from '../api/client.js';
import { useCart } from '../context/CartContext.jsx';
import { CATEGORIES, FORMATS } from '../utils/helpers.js';
import BookCard from '../components/BookCard.jsx';
import Pagination from '../components/Pagination.jsx';

const PAGE_LIMIT = 10;

export default function CatalogPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { rentalFeePerBook, rentalDurationDays } = useCart();

  const urlSearch = searchParams.get('search') || '';
  const urlCategory = searchParams.get('category') || 'all';
  const urlFormat = searchParams.get('format') || 'all';
  const urlAvailability = searchParams.get('availability') || 'all';
  const urlSort = searchParams.get('sort') || 'title_asc';
  const urlPage = Math.max(parseInt(searchParams.get('page'), 10) || 1, 1);

  const [searchInput, setSearchInput] = useState(urlSearch);
  const [books, setBooks] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setSearchInput(urlSearch);
  }, [urlSearch]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    const params = new URLSearchParams();
    params.set('page', String(urlPage));
    params.set('limit', String(PAGE_LIMIT));
    if (urlSearch) params.set('search', urlSearch);
    if (urlCategory && urlCategory !== 'all') params.set('category', urlCategory);
    if (urlFormat && urlFormat !== 'all') params.set('format', urlFormat);
    if (urlAvailability && urlAvailability !== 'all') params.set('availability', urlAvailability);
    if (urlSort && urlSort !== 'title_asc') params.set('sort', urlSort);

    apiRequest(`/books?${params.toString()}`)
      .then((data) => {
        if (!active) return;
        setBooks(data.books);
        setPagination(data.pagination);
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
  }, [urlSearch, urlCategory, urlFormat, urlAvailability, urlSort, urlPage]);

  function updateFilters(patch) {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([key, val]) => {
      if (!val || val === 'all' || (key === 'sort' && val === 'title_asc')) {
        next.delete(key);
      } else {
        next.set(key, String(val));
      }
    });
    if (!('page' in patch)) {
      next.set('page', '1');
    }
    setSearchParams(next);
  }

  function handleSearchSubmit(e) {
    e.preventDefault();
    updateFilters({ search: searchInput.trim() });
  }

  function handleClear() {
    setSearchInput('');
    setSearchParams({});
  }

  function handlePageChange(nextPage) {
    updateFilters({ page: nextPage });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Book Catalog</h1>
          <p className="subtitle">
            Browse available titles and rent any book for a flat fee of ${rentalFeePerBook.toFixed(2)} ({rentalDurationDays} days).
          </p>
        </div>
      </div>

      <section className="panel">
        <form className="filters-form" onSubmit={handleSearchSubmit}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label htmlFor="search-input">Search</label>
            <input
              id="search-input"
              type="text"
              placeholder="Title, author, or keyword..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label htmlFor="category-filter">Category</label>
            <select
              id="category-filter"
              value={urlCategory}
              onChange={(e) => updateFilters({ category: e.target.value })}
            >
              <option value="all">All categories</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label htmlFor="format-filter">Format</label>
            <select
              id="format-filter"
              value={urlFormat}
              onChange={(e) => updateFilters({ format: e.target.value })}
            >
              <option value="all">All formats</option>
              {FORMATS.map((fmt) => (
                <option key={fmt} value={fmt}>
                  {fmt}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label htmlFor="availability-filter">Availability</label>
            <select
              id="availability-filter"
              value={urlAvailability}
              onChange={(e) => updateFilters({ availability: e.target.value })}
            >
              <option value="all">All books</option>
              <option value="available">Available only</option>
            </select>
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label htmlFor="sort-filter">Sort</label>
            <select
              id="sort-filter"
              value={urlSort}
              onChange={(e) => updateFilters({ sort: e.target.value })}
            >
              <option value="title_asc">Title (A–Z)</option>
              <option value="title_desc">Title (Z–A)</option>
              <option value="newest">Newest added</option>
              <option value="copies_desc">Most copies</option>
            </select>
          </div>

          <div className="inline-actions">
            <button type="submit" className="btn btn-primary">
              Search
            </button>
            <button type="button" className="btn" onClick={handleClear}>
              Reset
            </button>
          </div>
        </form>
      </section>

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <div className="panel">Loading catalog...</div>
      ) : books.length === 0 ? (
        <div className="panel empty-state">
          <p>No books matched your search or filter selection.</p>
          <button type="button" className="btn" onClick={handleClear}>
            Clear filters
          </button>
        </div>
      ) : (
        <>
          <div className="results-meta">
            Showing {books.length} of {pagination ? pagination.total : books.length} books
            {pagination ? ` (page ${pagination.page} of ${pagination.totalPages})` : ''}
          </div>

          <div className="book-grid">
            {books.map((book) => (
              <BookCard key={book._id} book={book} />
            ))}
          </div>

          <Pagination pagination={pagination} onPageChange={handlePageChange} />
        </>
      )}
    </div>
  );
}
