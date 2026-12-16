import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { getSafeRedirect } from '../utils/helpers.js';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTo = getSafeRedirect(searchParams.get('redirect'));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email, password);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemo(demoEmail, demoPassword) {
    setEmail(demoEmail);
    setPassword(demoPassword);
  }

  return (
    <div className="panel auth-card">
      <h1 style={{ marginTop: 0, fontSize: '1.45rem' }}>Log in</h1>
      <p className="subtitle" style={{ marginTop: 0, marginBottom: 16 }}>
        Sign in to access your saved cart, checkout, and rental history.
      </p>

      {error && <div className="alert alert-error">{error}</div>}

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <div className="form-group">
          <label htmlFor="login-password">Password</label>
          <input
            id="login-password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={submitting}>
          {submitting ? 'Signing in...' : 'Log in'}
        </button>
      </form>

      <p style={{ marginTop: 14, marginBottom: 0, fontSize: '0.9rem' }}>
        New here?{' '}
        <Link to={`/register${redirectTo !== '/' ? `?redirect=${encodeURIComponent(redirectTo)}` : ''}`}>
          Create an account
        </Link>
      </p>

      <div className="demo-box">
        <p>
          <strong>Seeded demo accounts:</strong>
        </p>
        <p>
          Reader: <code>alice@example.com</code> / <code>Reader123!</code>{' '}
          <button
            type="button"
            className="btn btn-sm"
            style={{ padding: '2px 7px', fontSize: '0.78rem', marginLeft: 4 }}
            onClick={() => fillDemo('alice@example.com', 'Reader123!')}
          >
            Fill
          </button>
        </p>
        <p style={{ marginBottom: 0 }}>
          Admin: <code>admin@library.local</code> / <code>Admin123!</code>{' '}
          <button
            type="button"
            className="btn btn-sm"
            style={{ padding: '2px 7px', fontSize: '0.78rem', marginLeft: 4 }}
            onClick={() => fillDemo('admin@library.local', 'Admin123!')}
          >
            Fill
          </button>
        </p>
      </div>
    </div>
  );
}
