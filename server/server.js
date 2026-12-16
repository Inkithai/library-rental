const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '.env') });

const app = require('./app');
const { connectDB, closeDB } = require('./config/db');
const Book = require('./models/Book');
const { seedDatabase } = require('./seed/seed');

const PORT = parseInt(process.env.PORT, 10) || 5000;
const HOST = '0.0.0.0';

let server = null;

async function start() {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET environment variable is required.');
  }

  const { inMemory } = await connectDB();

  // When running with in-memory MongoDB for local preview, auto-seed once so the catalog is populated
  if (inMemory) {
    const count = await Book.countDocuments();
    if (count === 0) {
      await seedDatabase({ reset: false });
    }
  }

  server = app.listen(PORT, HOST, () => {
    console.log(`Library Rental API listening on http://${HOST}:${PORT}`);
  });
}

async function shutdown(signal) {
  console.log(`\nReceived ${signal}, shutting down...`);
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await closeDB();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
