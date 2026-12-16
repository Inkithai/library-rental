const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

process.env.NODE_ENV = 'test';
process.env.USE_IN_MEMORY_DB = 'true';
process.env.JWT_SECRET = 'test-only-jwt-secret-key-for-automated-suite';
process.env.USE_ETHEREAL = 'false';
process.env.SMTP_HOST = '';
process.env.RENTAL_FEE_PER_BOOK = '4.00';
process.env.RENTAL_DURATION_DAYS = '14';

const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const app = require('../app');
const Book = require('../models/Book');
const User = require('../models/User');
const { connectDB, closeDB } = require('../config/db');
const { seedDatabase } = require('../seed/seed');
const { protect, createRateLimiter } = require('../middleware/auth');
const {
  isValidObjectId,
  parseInteger,
  hasValidImageSignature,
} = require('../utils/validation');
const { buildRentalConfirmationEmail } = require('../utils/mailer');

const SAMPLE_PNG = fs.readFileSync(
  path.join(__dirname, '..', 'seed', 'covers', '1984.png')
);
const EMAIL_LOG_DIR = path.join(__dirname, '..', 'logs', 'emails');

let server;
let baseUrl;
let adminToken;
let aliceToken;
let secondUserToken;
const createdEmailFiles = [];

async function api(route, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  let body = options.body;
  if (body && !(body instanceof FormData) && typeof body === 'object') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }

  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method || 'GET',
    headers,
    body,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, headers: res.headers, data };
}

before(async () => {
  await connectDB();
  await seedDatabase({ reset: true });
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await closeDB();
  for (const relPath of createdEmailFiles) {
    const absPath = path.join(__dirname, '..', relPath);
    if (fs.existsSync(absPath)) fs.unlinkSync(absPath);
  }
  if (fs.existsSync(EMAIL_LOG_DIR) && fs.readdirSync(EMAIL_LOG_DIR).length === 0) {
    fs.rmdirSync(EMAIL_LOG_DIR);
  }
});

describe('Unit helpers', () => {
  it('validates strict 24-hex ObjectIds and rejects 12-char strings and non-strings', () => {
    assert.equal(isValidObjectId('507f1f77bcf86cd799439011'), true);
    assert.equal(isValidObjectId('abcdefghijkl'), false);
    assert.equal(isValidObjectId({ $ne: '' }), false);
    assert.equal(isValidObjectId(''), false);
  });

  it('validates integers strictly with optional min/max bounds', () => {
    assert.deepEqual(parseInteger('0', 'Copies', { min: 0 }), { value: 0 });
    assert.ok(parseInteger('', 'Copies', { min: 0 }).error);
    assert.ok(parseInteger('2.5', 'Copies', { min: 0 }).error);
    assert.ok(parseInteger(true, 'Copies', { min: 0 }).error);
    assert.deepEqual(parseInteger('3', 'Quantity', { min: 1 }), { value: 3 });
    assert.ok(parseInteger('0', 'Quantity', { min: 1 }).error);
    assert.deepEqual(parseInteger('2024', 'Published year', { min: 1000, max: 2100 }), { value: 2024 });
    assert.ok(parseInteger('999', 'Published year', { min: 1000, max: 2100 }).error);
  });

  it('enforces whole-number availableCopies at the Mongoose schema level', () => {
    const book = new Book({
      title: 'Fraction Test',
      author: 'Author',
      description: 'Schema validation test',
      category: 'Fiction',
      formats: ['Paperback'],
      availableCopies: 2.5,
      coverImageId: new mongoose.Types.ObjectId(),
    });
    const validationError = book.validateSync();
    assert.ok(validationError && validationError.errors.availableCopies);
  });

  it('rate limits repeated requests with 429 and Retry-After header', () => {
    const limiter = createRateLimiter({ windowMs: 60000, max: 2, message: 'Slow down' });
    const req = { ip: '10.0.0.1', baseUrl: '/api/auth', path: '/login' };
    const headers = {};
    let statusCode = 200;
    let body = null;
    const res = {
      setHeader(k, v) {
        headers[k] = v;
      },
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        body = payload;
        return this;
      },
    };
    let nextCalls = 0;
    limiter(req, res, () => { nextCalls += 1; });
    limiter(req, res, () => { nextCalls += 1; });
    limiter(req, res, () => { nextCalls += 1; });
    assert.equal(nextCalls, 2);
    assert.equal(statusCode, 429);
    assert.ok(Number(headers['Retry-After']) >= 1);
    assert.equal(body.message, 'Slow down');
  });

  it('forwards non-JWT database errors in protect middleware to next(err)', async () => {
    const token = jwt.sign({ id: '507f1f77bcf86cd799439011' }, process.env.JWT_SECRET);
    const originalFindById = User.findById;
    const dbFailure = new Error('MongoDB temporarily unavailable');
    User.findById = () => ({ select: async () => { throw dbFailure; } });
    let forwardedError = null;
    let statusCalled = false;
    try {
      await protect(
        { headers: { authorization: `Bearer ${token}` } },
        { status() { statusCalled = true; return this; }, json() { return this; } },
        (err) => { forwardedError = err; }
      );
    } finally {
      User.findById = originalFindById;
    }
    assert.equal(statusCalled, false);
    assert.equal(forwardedError, dbFailure);
  });

  it('checks image magic bytes for PNG/JPEG/WebP', () => {
    assert.equal(hasValidImageSignature(SAMPLE_PNG, 'image/png'), true);
    assert.equal(hasValidImageSignature(Buffer.from('<html><script>alert(1)</script></html>'), 'image/png'), false);
    assert.equal(hasValidImageSignature(Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(8).fill(0)]), 'image/jpeg'), true);
    assert.equal(hasValidImageSignature(Buffer.from('RIFF\x00\x00\x00\x00WEBP\x00\x00'), 'image/webp'), true);
  });

  it('escapes HTML including single quotes in confirmation emails', () => {
    const mail = buildRentalConfirmationEmail(
      { name: "O'Connor <Admin>", email: 'test@example.com' },
      {
        _id: '507f1f77bcf86cd799439011',
        orderNumber: 'ORD-20261215-ABC123',
        orderDate: new Date('2026-12-15T00:00:00Z'),
        dueDate: new Date('2026-12-29T00:00:00Z'),
        totalRentalFee: 4,
        items: [
          {
            title: "Book 'Title' & More",
            author: 'A. Author',
            format: 'Paperback',
            quantity: 1,
            unitFee: 4,
            lineTotal: 4,
          },
        ],
      }
    );
    assert.ok(mail.html.includes('O&#39;Connor &lt;Admin&gt;'));
    assert.ok(mail.html.includes('Book &#39;Title&#39; &amp; More'));
  });
});

describe('Security headers & CORS', () => {
  it('omits X-Powered-By and sets nosniff and Referrer-Policy', async () => {
    const res = await api('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  });

  it('blocks disallowed origins in production mode', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevClientUrl = process.env.CLIENT_URL;
    process.env.NODE_ENV = 'production';
    process.env.CLIENT_URL = 'https://allowed.example.com';
    try {
      const denied = await api('/api/health', {
        headers: { Origin: 'https://evil.example.com' },
      });
      assert.equal(denied.status, 403);

      const allowed = await api('/api/health', {
        headers: { Origin: 'https://allowed.example.com' },
      });
      assert.equal(allowed.status, 200);
      assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://allowed.example.com');
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevClientUrl === undefined) delete process.env.CLIENT_URL;
      else process.env.CLIENT_URL = prevClientUrl;
    }
  });
});

describe('Authentication & Authorization', () => {
  it('rejects non-string JSON payloads and whitespace-only passwords', async () => {
    const objEmail = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Bad', email: { $ne: '' }, password: 'Password1!' },
    });
    assert.equal(objEmail.status, 400);

    const spacesPwd = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Spaces', email: 'spaces@example.com', password: '      ' },
    });
    assert.equal(spacesPwd.status, 400);
  });

  it('registers a new user, rejects duplicates, and never returns password hashes', async () => {
    const reg = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Bob Test', email: 'bob.test@example.com', password: 'Password123!' },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.user.password, undefined);
    assert.equal(reg.data.user.role, 'user');
    secondUserToken = reg.data.token;

    const dup = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Bob Dup', email: 'bob.test@example.com', password: 'Password123!' },
    });
    assert.equal(dup.status, 409);
  });

  it('logs in seeded admin and reader accounts and rejects invalid tokens', async () => {
    const admin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@library.local', password: 'Admin123!' },
    });
    assert.equal(admin.status, 200);
    adminToken = admin.data.token;

    const alice = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'Reader123!' },
    });
    assert.equal(alice.status, 200);
    aliceToken = alice.data.token;

    const badToken = await api('/api/auth/me', { token: 'invalid.jwt.token' });
    assert.equal(badToken.status, 401);
  });
});

describe('Catalog, GridFS Covers & Upload Validation', () => {
  it('returns seeded catalog with pagination and strict ObjectId rejection', async () => {
    const list = await api('/api/books?page=1&limit=10');
    assert.equal(list.status, 200);
    assert.equal(list.data.pagination.total, 24);
    assert.equal(list.data.books.length, 10);

    const twelveChar = await api('/api/books/abcdefghijkl');
    assert.equal(twelveChar.status, 400);

    const unknownCat = await api('/api/books?category=NoSuchCategory');
    assert.equal(unknownCat.status, 200);
    assert.equal(unknownCat.data.books.length, 0);
    assert.equal(unknownCat.data.pagination.total, 0);

    const unknownFmt = await api('/api/books?format=Scroll');
    assert.equal(unknownFmt.status, 200);
    assert.equal(unknownFmt.data.books.length, 0);
    assert.equal(unknownFmt.data.pagination.total, 0);
  });

  it('streams valid GridFS cover image bytes', async () => {
    const list = await api('/api/books?limit=1');
    const coverRes = await fetch(`${baseUrl}${list.data.books[0].coverUrl}`);
    assert.equal(coverRes.status, 200);
    assert.ok((coverRes.headers.get('content-type') || '').startsWith('image/'));
    const bytes = await coverRes.arrayBuffer();
    assert.ok(bytes.byteLength > 100);
  });

  it('rejects spoofed MIME uploads and validates publishedYear / pages before GridFS upload', async () => {
    const spoofedForm = new FormData();
    spoofedForm.append('title', 'Spoof Book');
    spoofedForm.append('author', 'Attacker');
    spoofedForm.append('description', 'Should fail signature check.');
    spoofedForm.append('category', 'Fiction');
    spoofedForm.append('formats', 'Paperback');
    spoofedForm.append('availableCopies', '2');
    spoofedForm.append(
      'cover',
      new Blob(['<html>not really a png file!</html>'], { type: 'image/png' }),
      'evil.png'
    );
    const spoofRes = await api('/api/books', {
      method: 'POST',
      token: adminToken,
      body: spoofedForm,
    });
    assert.equal(spoofRes.status, 400);
    assert.match(spoofRes.data.message, /does not match/i);

    const badYearForm = new FormData();
    badYearForm.append('title', 'Year Book');
    badYearForm.append('author', 'Author');
    badYearForm.append('description', 'Invalid year test.');
    badYearForm.append('category', 'Fiction');
    badYearForm.append('formats', 'Paperback');
    badYearForm.append('publishedYear', 'not-a-year');
    badYearForm.append('cover', new Blob([SAMPLE_PNG], { type: 'image/png' }), 'cover.png');
    const yearRes = await api('/api/books', {
      method: 'POST',
      token: adminToken,
      body: badYearForm,
    });
    assert.equal(yearRes.status, 400);

    const blankTitleForm = new FormData();
    blankTitleForm.append('title', '   ');
    blankTitleForm.append('author', 'Author');
    blankTitleForm.append('description', 'Whitespace title test.');
    blankTitleForm.append('category', 'Fiction');
    blankTitleForm.append('formats', 'Paperback');
    blankTitleForm.append('cover', new Blob([SAMPLE_PNG], { type: 'image/png' }), 'cover.png');
    const blankTitleRes = await api('/api/books', {
      method: 'POST',
      token: adminToken,
      body: blankTitleForm,
    });
    assert.equal(blankTitleRes.status, 400);
  });

  it('creates, updates (including clearing optional fields), and deletes a book with GridFS cleanup', async () => {
    const createForm = new FormData();
    createForm.append('title', 'Audit Regression Book');
    createForm.append('author', 'Senior Engineer');
    createForm.append('description', 'Temporary book for test verification.');
    createForm.append('category', 'Academic');
    createForm.append('formats', 'Paperback');
    createForm.append('formats', 'E-Book');
    createForm.append('availableCopies', '4');
    createForm.append('isbn', '978-0-123456-78-9');
    createForm.append('publishedYear', '2024');
    createForm.append('pages', '320');
    createForm.append('cover', new Blob([SAMPLE_PNG], { type: 'image/png' }), 'cover.png');

    const created = await api('/api/books', {
      method: 'POST',
      token: adminToken,
      body: createForm,
    });
    assert.equal(created.status, 201);
    const bookId = created.data.book._id;

    const badCopies = await api(`/api/books/${bookId}`, {
      method: 'PUT',
      token: adminToken,
      body: { availableCopies: '' },
    });
    assert.equal(badCopies.status, 400);

    const blankTitle = await api(`/api/books/${bookId}`, {
      method: 'PUT',
      token: adminToken,
      body: { title: '   ' },
    });
    assert.equal(blankTitle.status, 400);

    const nonStringTitle = await api(`/api/books/${bookId}`, {
      method: 'PUT',
      token: adminToken,
      body: { title: 123 },
    });
    assert.equal(nonStringTitle.status, 400);

    const updated = await api(`/api/books/${bookId}`, {
      method: 'PUT',
      token: adminToken,
      body: { isbn: '', publishedYear: '', pages: '' },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.book.isbn, '');
    assert.equal(updated.data.book.publishedYear, undefined);
    assert.equal(updated.data.book.pages, undefined);

    // Add book to secondUser's cart, delete book, and confirm cart prunes it without error
    await api('/api/cart/items', {
      method: 'POST',
      token: secondUserToken,
      body: { bookId, format: 'Paperback', quantity: 1 },
    });

    const deleted = await api(`/api/books/${bookId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(deleted.status, 200);
    const afterDelete = await api(`/api/books/${bookId}`);
    assert.equal(afterDelete.status, 404);

    const prunedCart = await api('/api/cart', { token: secondUserToken });
    assert.equal(prunedCart.status, 200);
    assert.equal(prunedCart.data.cart.items.length, 0);
    assert.ok(prunedCart.data.cart.warnings.length > 0);
  });
});

describe('Cart, Concurrent Checkout, Email & Returns', () => {
  it('handles concurrent initial cart requests atomically without duplicate-key errors', async () => {
    const reg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Concurrent Cart Reader',
        email: 'concurrent-cart@example.com',
        password: 'Password123!',
      },
    });
    assert.equal(reg.status, 201);

    const results = await Promise.all([
      api('/api/cart', { token: reg.data.token }),
      api('/api/cart', { token: reg.data.token }),
      api('/api/cart', { token: reg.data.token }),
    ]);

    for (const res of results) {
      assert.equal(res.status, 200);
      assert.equal(res.data.cart.items.length, 0);
    }
    const ids = new Set(results.map((r) => String(r.data.cart.id)));
    assert.equal(ids.size, 1);
  });

  it('merges guest cart in batch and rejects invalid non-integer quantity updates', async () => {
    const list = await api('/api/books?availability=available&limit=2');
    const [b1, b2] = list.data.books;

    const merged = await api('/api/cart/merge', {
      method: 'POST',
      token: aliceToken,
      body: {
        items: [
          { bookId: b1._id, format: b1.formats[0], quantity: 1 },
          { bookId: b2._id, format: b2.formats[0], quantity: 1 },
        ],
      },
    });
    assert.equal(merged.status, 200);
    assert.equal(merged.data.cart.totalItems, 2);
    const firstCartItem = merged.data.cart.items[0];
    assert.ok(firstCartItem.title);
    assert.ok(firstCartItem.author);
    assert.ok(firstCartItem.category);
    assert.ok(Array.isArray(firstCartItem.availableFormats));
    assert.match(firstCartItem.coverUrl, /^\/api\/books\/[0-9a-f]{24}\/cover\?v=[0-9a-f]{24}$/i);

    const itemId = merged.data.cart.items[0]._id;
    const badQty = await api(`/api/cart/items/${itemId}`, {
      method: 'PATCH',
      token: aliceToken,
      body: { quantity: '2abc' },
    });
    assert.equal(badQty.status, 400);
  });

  it('prevents double-checkout races, creates one order, saves email, enforces ownership, and restores stock on return', async () => {
    const beforeCart = await api('/api/cart', { token: aliceToken });
    const firstBookId = beforeCart.data.cart.items[0].bookId;
    const beforeBook = await api(`/api/books/${firstBookId}`);
    const initialCopies = beforeBook.data.book.availableCopies;

    const [res1, res2] = await Promise.all([
      api('/api/orders/checkout', { method: 'POST', token: aliceToken }),
      api('/api/orders/checkout', { method: 'POST', token: aliceToken }),
    ]);
    const statuses = [res1.status, res2.status].sort();
    assert.deepEqual(statuses, [201, 400]);

    const success = res1.status === 201 ? res1 : res2;
    const order = success.data.order;
    const emailStatus = success.data.emailStatus;
    assert.match(order.orderNumber, /^ORD-\d{8}-[A-F0-9]{6}$/);
    assert.equal(emailStatus.sent, true);
    if (emailStatus.savedFilePath) {
      createdEmailFiles.push(emailStatus.savedFilePath);
      const eml = fs.readFileSync(path.join(__dirname, '..', emailStatus.savedFilePath), 'utf8');
      assert.ok(eml.includes(order.orderNumber));
      assert.ok(eml.includes('Total Rental Fee'));
    }

    const otherUserOrderRead = await api(`/api/orders/${order._id}`, {
      token: secondUserToken,
    });
    assert.equal(otherUserOrderRead.status, 403);

    const afterCheckoutBook = await api(`/api/books/${firstBookId}`);
    assert.equal(afterCheckoutBook.data.book.availableCopies, initialCopies - 1);

    const returned = await api(`/api/orders/${order._id}/return`, {
      method: 'PATCH',
      token: adminToken,
    });
    assert.equal(returned.status, 200);
    assert.equal(returned.data.order.status, 'Returned');

    const doubleReturn = await api(`/api/orders/${order._id}/return`, {
      method: 'PATCH',
      token: adminToken,
    });
    assert.equal(doubleReturn.status, 400);

    const afterReturnBook = await api(`/api/books/${firstBookId}`);
    assert.equal(afterReturnBook.data.book.availableCopies, initialCopies);
    assert.ok(mongoose.connection.readyState === 1);
  });

  it('restores the claimed cart when checkout fails with 409 insufficient stock', async () => {
    const list = await api('/api/books?availability=available&limit=1');
    const book = list.data.books[0];

    await api('/api/cart/items', {
      method: 'POST',
      token: secondUserToken,
      body: { bookId: book._id, format: book.formats[0], quantity: 1 },
    });

    const originalCopies = book.availableCopies;
    await Book.findByIdAndUpdate(book._id, { availableCopies: 0 });
    try {
      const res = await api('/api/orders/checkout', {
        method: 'POST',
        token: secondUserToken,
      });
      assert.equal(res.status, 409);

      const cartAfter = await api('/api/cart', { token: secondUserToken });
      assert.equal(cartAfter.status, 200);
      assert.equal(cartAfter.data.cart.items.length, 1);
      assert.equal(cartAfter.data.cart.items[0].bookId, book._id);
    } finally {
      await Book.findByIdAndUpdate(book._id, { availableCopies: originalCopies });
      await api('/api/cart', { method: 'DELETE', token: secondUserToken });
    }
  });
});
