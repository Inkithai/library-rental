const express = require('express');
const {
  getCatalogMeta,
  getBooks,
  getBookById,
  getBookCover,
  createBook,
  updateBook,
  uploadBookCover,
  deleteBook,
} = require('../controllers/bookController');
const { protect, adminOnly } = require('../middleware/auth');
const { uploadCover } = require('../middleware/upload');

const router = express.Router();

// Public catalog & GridFS cover streaming routes
router.get('/meta', getCatalogMeta);
router.get('/', getBooks);
router.get('/:id/cover', getBookCover);
router.get('/:id', getBookById);

// Admin catalog management (cover images uploaded via Multer and stored in GridFS)
router.post('/', protect, adminOnly, uploadCover.single('cover'), createBook);
router.put('/:id', protect, adminOnly, uploadCover.single('cover'), updateBook);
router.post('/:id/cover', protect, adminOnly, uploadCover.single('cover'), uploadBookCover);
router.delete('/:id', protect, adminOnly, deleteBook);

module.exports = router;
