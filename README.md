# Library & Book Rental Management System

A full-stack MERN app for browsing books, managing a rental cart, placing orders, and handling inventory with cover images stored in MongoDB GridFS.

## Features

- Browse, search, filter (category, format, availability), sort, and paginate books
- Book cover upload and streaming via Multer and MongoDB GridFS (JPEG, PNG, WebP, max 5 MB)
- JWT authentication with bcrypt password hashing and role-based access (`user` / `admin`)
- Guest cart in `localStorage` that merges into MongoDB on login or signup
- Atomic checkout with stock validation, rollback on conflict, and 14-day due dates
- Order confirmation emails via Nodemailer (SMTP, Ethereal, or local `.eml` fallback)
- Admin panel for adding, editing, deleting books, and marking orders returned

## Tech Stack

- **Backend:** Node.js, Express 4, MongoDB, Mongoose 8, GridFS, Multer 2, JWT, bcrypt, Nodemailer
- **Frontend:** React 18, Vite 6, React Router 6
- **Tests:** Node built-in test runner (`node:test`) with `mongodb-memory-server`

## Project Structure

```text
library-rental/
├── package.json        # Root shortcut scripts (optional)
├── server/             # Express API, models, GridFS, seed script, tests
│   ├── config/
│   ├── controllers/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── seed/           # 24 demo books + PNG covers
│   ├── tests/
│   ├── utils/
│   ├── app.js
│   └── server.js
└── client/             # React + Vite frontend
    ├── vite.config.js
    └── src/
```

## Local Setup

### Prerequisites

- Node.js 18+
- MongoDB (local or Atlas), **or** use the built-in in-memory DB mode (`USE_IN_MEMORY_DB=true`)

### 1. Install dependencies

```bash
git clone https://github.com/Inkithai/library-rental.git
cd library-rental
npm run install:all
```

*(You can also run `npm install` separately inside `server/` and `client/`.)*

### 2. Configure environment

```bash
cp server/.env.example server/.env
```

Update `server/.env`:

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `5000` | API port |
| `CLIENT_URL` | `http://localhost:5173` | Allowed CORS origin(s), comma-separated |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/library_rental` | Local or Atlas URI |
| `USE_IN_MEMORY_DB` | `false` | Set `true` to run without MongoDB (auto-seeds, resets on stop) |
| `JWT_SECRET` | — | Required; use a long random string |
| `JWT_EXPIRES_IN` | `7d` | Token expiry |
| `RENTAL_FEE_PER_BOOK` | `4.00` | Flat rental fee per book |
| `RENTAL_DURATION_DAYS` | `14` | Loan period in days |
| `SMTP_HOST` / `PORT` / `SECURE` / `USER` / `PASS` | blank | Optional SMTP credentials |
| `USE_ETHEREAL` | `false` | Set `true` (with blank SMTP) for Ethereal preview URLs |

If neither SMTP nor Ethereal is configured, confirmation emails are saved to `server/logs/emails/<orderNumber>.eml`.

### 3. Seed demo data

Skip this if `USE_IN_MEMORY_DB=true` (it seeds automatically on startup).

```bash
npm run seed
```

To wipe books, covers, carts, and orders and re-seed:

```bash
npm run seed:reset
```

### 4. Start dev servers

Run in two terminals:

```bash
# Terminal 1 — API (http://localhost:5000)
npm run server

# Terminal 2 — Client (http://localhost:5173)
npm run client
```

Vite proxies `/api/*` requests to `http://127.0.0.1:5000`.

### 5. Run tests

```bash
npm test
```

## Demo Accounts

| Role | Email | Password |
| --- | --- | --- |
| Reader | `alice@example.com` | `Reader123!` |
| Admin | `admin@library.local` | `Admin123!` |

## API Endpoints

### Auth (`/api/auth`)

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/register` | Public | Create reader account |
| `POST` | `/login` | Public | Log in and get JWT |
| `GET` | `/me` | Auth | Get current user |

### Books & Covers (`/api/books`, `/api/files`)

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/books/meta` | Public | Categories, formats, fee, loan duration |
| `GET` | `/api/books` | Public | List with `search`, `category`, `format`, `availability`, `sort`, `page`, `limit` |
| `GET` | `/api/books/:id` | Public | Book details |
| `GET` | `/api/books/:id/cover` | Public | Stream cover from GridFS |
| `GET` | `/api/files/:fileId` | Public | Stream GridFS file by ID |
| `POST` | `/api/books` | Admin | Create book (`multipart/form-data`, field `cover`) |
| `PUT` | `/api/books/:id` | Admin | Update book and optional cover |
| `POST` | `/api/books/:id/cover` | Admin | Replace cover only |
| `DELETE` | `/api/books/:id` | Admin | Delete book and its cover |

### Cart (`/api/cart`)

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/` | Auth | Get cart |
| `POST` | `/items` | Auth | Add item (`bookId`, `format`, `quantity`) |
| `PATCH` | `/items/:itemId` | Auth | Update quantity (`0` removes item) |
| `DELETE` | `/items/:itemId` | Auth | Remove item |
| `DELETE` | `/` | Auth | Clear cart |
| `POST` | `/merge` | Auth | Merge guest cart items |

### Orders (`/api/orders`)

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/checkout` | Auth | Place rental order |
| `GET` | `/` | Auth | Current user's orders |
| `GET` | `/:id` | Owner/Admin | Single order |
| `GET` | `/admin/all` | Admin | All orders |
| `PATCH` | `/:id/return` | Admin | Mark order returned and restore stock |

## Deployment (Atlas + Render + Vercel)

### 1. MongoDB Atlas

1. Create a free M0 cluster, add a DB user, and allow network access (`0.0.0.0/0` for Render Free).
2. Copy the `mongodb+srv://...` URI (include a database name like `library_rental`).
3. Seed once from your machine:

```bash
cd server
MONGODB_URI="<your-atlas-uri>" USE_IN_MEMORY_DB=false npm run seed
```

### 2. Render (Backend)

Create a **Web Service** from this repo:

- **Root Directory:** `server`
- **Build Command:** `npm install`
- **Start Command:** `npm start`
- **Env vars:** `NODE_ENV=production`, `USE_IN_MEMORY_DB=false`, `MONGODB_URI`, `JWT_SECRET`, `JWT_EXPIRES_IN=7d`, `CLIENT_URL=https://<your-app>.vercel.app`, `RENTAL_FEE_PER_BOOK=4.00`, `RENTAL_DURATION_DAYS=14`

> Render Free blocks outbound SMTP ports (`25`, `465`, `587`), sleeps after 15 min idle, and wipes local files on restart. Leave `SMTP_HOST` blank on Free (checkout still works) or switch to a paid instance / HTTPS email API if you need live emails. Book covers stay safe in Atlas GridFS.

### 3. Vercel (Frontend)

Add `client/vercel.json` and commit it so `/api/*` proxies to Render and SPA routes resolve cleanly:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "rewrites": [
    {
      "source": "/api/:path*",
      "destination": "https://<your-render-service>.onrender.com/api/:path*"
    },
    {
      "source": "/(.*)",
      "destination": "/index.html"
    }
  ]
}
```

Import the repo in Vercel with **Framework Preset:** `Vite`, **Root Directory:** `client`, **Build Command:** `npm run build`, and **Output Directory:** `dist`.

## Author

- GitHub: [@Inkithai](https://github.com/Inkithai)
