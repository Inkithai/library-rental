const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const { connectDB, closeDB } = require('../config/db');
const Book = require('../models/Book');
const User = require('../models/User');
const Cart = require('../models/Cart');
const RentalOrder = require('../models/RentalOrder');
const { getBucket, uploadBufferToGridFS } = require('../utils/gridfs');
const demoBooks = require('./books');

const COVERS_DIR = path.join(__dirname, 'covers');

const DEMO_USERS = [
  {
    name: 'Library Admin',
    email: 'admin@library.local',
    password: 'Admin123!',
    role: 'admin',
  },
  {
    name: 'Alice Reader',
    email: 'alice@example.com',
    password: 'Reader123!',
    role: 'user',
  },
];

async function clearExistingData() {
  await Promise.all([
    Book.deleteMany({}),
    Cart.deleteMany({}),
    RentalOrder.deleteMany({}),
  ]);

  const bucket = getBucket();
  const files = await bucket.find({}).toArray();
  for (const file of files) {
    await bucket.delete(file._id);
  }
}

async function seedDatabase({ reset = false } = {}) {
  if (reset) {
    console.log('Reset flag enabled: clearing existing books, covers, carts, and orders...');
    await clearExistingData();
  }

  let usersCreated = 0;
  for (const u of DEMO_USERS) {
    const existing = await User.findOne({ email: u.email });
    if (!existing) {
      await User.create(u);
      usersCreated += 1;
    }
  }

  let booksCreated = 0;
  let booksSkipped = 0;

  for (const entry of demoBooks) {
    const existing = await Book.findOne({ title: entry.title, author: entry.author });
    if (existing) {
      booksSkipped += 1;
      continue;
    }

    const coverPath = path.join(COVERS_DIR, entry.coverFile);
    if (!fs.existsSync(coverPath)) {
      throw new Error(`Missing local cover image file: ${coverPath}`);
    }

    const buffer = fs.readFileSync(coverPath);
    const ext = path.extname(entry.coverFile).toLowerCase();
    const contentType = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';

    const coverImageId = await uploadBufferToGridFS(buffer, {
      filename: entry.coverFile,
      contentType,
      metadata: { seeded: true, bookTitle: entry.title },
    });

    await Book.create({
      title: entry.title,
      author: entry.author,
      description: entry.description,
      category: entry.category,
      formats: entry.formats,
      availableCopies: entry.availableCopies,
      isbn: entry.isbn,
      publishedYear: entry.publishedYear,
      pages: entry.pages,
      coverImageId,
      coverContentType: contentType,
    });

    booksCreated += 1;
  }

  const totalBooks = await Book.countDocuments();
  console.log(
    `Seed finished: ${booksCreated} books added (${booksSkipped} already existed, ${totalBooks} total), ${usersCreated} demo users added.`
  );
  return { booksCreated, booksSkipped, totalBooks, usersCreated };
}

if (require.main === module) {
  const shouldReset = process.argv.includes('--reset');
  connectDB()
    .then(() => seedDatabase({ reset: shouldReset }))
    .then(() => closeDB())
    .then(() => process.exit(0))
    .catch(async (err) => {
      console.error('Seed failed:', err);
      try {
        await closeDB();
      } catch {
        // ignore close errors during exit
      }
      process.exit(1);
    });
}

module.exports = { seedDatabase, DEMO_USERS };
