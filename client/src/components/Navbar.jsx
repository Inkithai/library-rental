import React from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useCart } from '../context/CartContext.jsx';

export default function Navbar() {
  const { user, logout } = useAuth();
  const { cart } = useCart();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/');
  }

  return (
    <header className="navbar">
      <div className="container navbar-inner">
        <Link to="/" className="brand">
          Campus Library
        </Link>

        <nav className="nav-links">
          <NavLink to="/" end className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
            Catalog
          </NavLink>

          <NavLink to="/cart" className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
            Cart
            <span className="cart-badge">{cart.totalItems || 0}</span>
          </NavLink>

          {user && (
            <NavLink
              to="/orders"
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              My Orders
            </NavLink>
          )}

          {user && user.role === 'admin' && (
            <NavLink
              to="/admin/books"
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              Manage Books
            </NavLink>
          )}

          {user ? (
            <>
              <span className="nav-user">
                {user.name}
                {user.role === 'admin' ? ' (Admin)' : ''}
              </span>
              <button type="button" className="btn btn-sm" onClick={handleLogout}>
                Log out
              </button>
            </>
          ) : (
            <>
              <NavLink
                to="/login"
                className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
              >
                Log in
              </NavLink>
              <Link to="/register" className="btn btn-primary btn-sm">
                Register
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
