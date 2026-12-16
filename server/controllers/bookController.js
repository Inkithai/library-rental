const Book = require('../models/Book');
const {
  CATEGORIES,
  FORMATS,
  getRentalFeePerBook,
  getRentalDurationDays,
} = require('../config/constants');
const {
  uploadBufferToGridFS,
  streamFileFromGridFS,
  deleteFileFromGridFS,
} = require('../utils/gridfs');
const {
  isValidObjectId,
  parseInteger,
  hasValidImageSignature,
} = require('../utils/validation');

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function emptyBooksResponse(page, limit) {
  return {
    books: [],
    pagination: {
      page,
      limit,
      total: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: page > 1,
    },
    rentalFeePerBook: getRentalFeePerBook(),
  };
}

function parseFormats(raw) {
  if (!raw) return [];
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        list = Array.isArray(parsed) ? parsed : [String(parsed)];
      } catch {
        list = trimmed.split(',');
      }
    } else {
      list = trimmed.split(',');
    }
  }
  const unique = [...new Set(list.map((item) => String(item).trim()).filter(Boolean))];
  return unique;
}

function getCatalogMeta(_req, res) {
  res.status(200).json({
    categories: CATEGORIES,
    formats: FORMATS,
    rentalFeePerBook: getRentalFeePerBook(),
    rentalDurationDays: getRentalDurationDays(),
  });
}

async function getBooks(req, res, next) {
  try {
    const search = String(req.query.search || req.query.q || '').trim();
    const category = String(req.query.category || '').trim();
    const format = String(req.query.format || '').trim();
    const availability = String(req.query.availability || 'all').trim().toLowerCase();
    const sortKey = String(req.query.sort || 'title_asc').trim();

    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 50);
    const skip = (page - 1) * limit;

    const filter = {};

    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ title: rx }, { author: rx }, { description: rx }];
    }

    if (category && category.toLowerCase() !== 'all') {
      const requested = category.split(',').map((c) => c.trim()).filter(Boolean);
      const valid = requested.filter((c) => CATEGORIES.includes(c));
      if (valid.length === 0) {
        return res.status(200).json(emptyBooksResponse(page, limit));
      }
      filter.category = valid.length === 1 ? valid[0] : { $in: valid };
    }

    if (format && format.toLowerCase() !== 'all') {
      const requested = format.split(',').map((f) => f.trim()).filter(Boolean);
      const valid = requested.filter((f) => FORMATS.includes(f));
      if (valid.length === 0) {
        return res.status(200).json(emptyBooksResponse(page, limit));
      }
      filter.formats = valid.length === 1 ? valid[0] : { $in: valid };
    }

    if (availability === 'available') {
      filter.availableCopies = { $gt: 0 };
    } else if (availability === 'unavailable') {
      filter.availableCopies = 0;
    }

    const sortOptions = {
      newest: { createdAt: -1, title: 1 },
      title_asc: { title: 1 },
      title_desc: { title: -1 },
      copies_desc: { availableCopies: -1, title: 1 },
    };
    const sort = sortOptions[sortKey] || sortOptions.title_asc;

    const [books, total] = await Promise.all([
      Book.find(filter).sort(sort).skip(skip).limit(limit),
      Book.countDocuments(filter),
    ]);

    const totalPages = Math.max(Math.ceil(total / limit), 1);

    res.status(200).json({
      books,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
      rentalFeePerBook: getRentalFeePerBook(),
    });
  } catch (err) {
    next(err);
  }
}

async function getBookById(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid book ID.' });
    }

    const book = await Book.findById(id);
    if (!book) {
      return res.status(404).json({ message: 'Book not found.' });
    }

    res.status(200).json({ book });
  } catch (err) {
    next(err);
  }
}

async function getBookCover(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid book ID.' });
    }

    const book = await Book.findById(id).select('coverImageId');
    if (!book || !book.coverImageId) {
      return res.status(404).json({ message: 'Book cover not found.' });
    }

    await streamFileFromGridFS(book.coverImageId, res);
  } catch (err) {
    next(err);
  }
}

async function getFileById(req, res, next) {
  try {
    await streamFileFromGridFS(req.params.fileId, res);
  } catch (err) {
    next(err);
  }
}

function validateCoverFile(file) {
  if (!file) return 'Cover image file (field name "cover") is required.';
  if (!file.buffer || file.buffer.length === 0) return 'Cover image file cannot be empty.';
  if (!hasValidImageSignature(file.buffer, file.mimetype)) {
    return 'Cover file content does not match a valid JPEG, PNG, or WebP image.';
  }
  return null;
}

function uploadCoverFile(file, metadata = {}) {
  const safeFilename = `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  return uploadBufferToGridFS(file.buffer, {
    filename: safeFilename,
    contentType: file.mimetype,
    metadata,
  });
}

async function createBook(req, res, next) {
  let uploadedCoverId = null;
  try {
    const { title, author, description, category, availableCopies, isbn, publishedYear, pages } =
      req.body || {};
    const formats = parseFormats(req.body && req.body.formats);

    const fileError = validateCoverFile(req.file);
    if (fileError) {
      return res.status(400).json({ message: fileError });
    }

    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    const cleanAuthor = typeof author === 'string' ? author.trim() : '';
    const cleanDescription = typeof description === 'string' ? description.trim() : '';
    const cleanCategory = typeof category === 'string' ? category.trim() : '';

    if (!cleanTitle || !cleanAuthor || !cleanDescription || !cleanCategory) {
      return res
        .status(400)
        .json({ message: 'Title, author, description, and category are required.' });
    }
    if (!CATEGORIES.includes(cleanCategory)) {
      return res
        .status(400)
        .json({ message: `Category must be one of: ${CATEGORIES.join(', ')}` });
    }
    if (formats.length === 0) {
      return res.status(400).json({ message: 'Select at least one format.' });
    }

    const invalidFormats = formats.filter((f) => !FORMATS.includes(f));
    if (invalidFormats.length > 0) {
      return res.status(400).json({ message: `Invalid format(s): ${invalidFormats.join(', ')}` });
    }

    let copiesValue = 1;
    if (availableCopies !== undefined) {
      const parsedCopies = parseInteger(availableCopies, 'Available copies', { min: 0 });
      if (parsedCopies.error) {
        return res.status(400).json({ message: parsedCopies.error });
      }
      copiesValue = parsedCopies.value;
    }

    let yearValue;
    if (publishedYear !== '' && publishedYear !== null && publishedYear !== undefined) {
      const yearResult = parseInteger(publishedYear, 'Published year', { min: 1000, max: 2100 });
      if (yearResult.error) return res.status(400).json({ message: yearResult.error });
      yearValue = yearResult.value;
    }

    let pagesValue;
    if (pages !== '' && pages !== null && pages !== undefined) {
      const pagesResult = parseInteger(pages, 'Pages', { min: 1 });
      if (pagesResult.error) return res.status(400).json({ message: pagesResult.error });
      pagesValue = pagesResult.value;
    }

    if (isbn !== undefined && isbn !== null && typeof isbn !== 'string') {
      return res.status(400).json({ message: 'ISBN must be a string.' });
    }
    const cleanIsbn = typeof isbn === 'string' ? isbn.trim() : '';

    uploadedCoverId = await uploadCoverFile(req.file, { uploadedBy: String(req.user._id) });

    const book = await Book.create({
      title: cleanTitle,
      author: cleanAuthor,
      description: cleanDescription,
      category: cleanCategory,
      formats,
      availableCopies: copiesValue,
      isbn: cleanIsbn,
      publishedYear: yearValue,
      pages: pagesValue,
      coverImageId: uploadedCoverId,
      coverContentType: req.file.mimetype,
    });

    res.status(201).json({ book });
  } catch (err) {
    if (uploadedCoverId) {
      await deleteFileFromGridFS(uploadedCoverId);
    }
    next(err);
  }
}

async function updateBook(req, res, next) {
  let newCoverId = null;
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid book ID.' });
    }

    const book = await Book.findById(id);
    if (!book) {
      return res.status(404).json({ message: 'Book not found.' });
    }

    if (req.file) {
      const fileError = validateCoverFile(req.file);
      if (fileError) {
        return res.status(400).json({ message: fileError });
      }
    }

    const body = req.body || {};
    const oldCoverId = book.coverImageId;

    if (body.title !== undefined) {
      const cleanTitle = typeof body.title === 'string' ? body.title.trim() : '';
      if (!cleanTitle) return res.status(400).json({ message: 'Title cannot be empty.' });
      book.title = cleanTitle;
    }
    if (body.author !== undefined) {
      const cleanAuthor = typeof body.author === 'string' ? body.author.trim() : '';
      if (!cleanAuthor) return res.status(400).json({ message: 'Author cannot be empty.' });
      book.author = cleanAuthor;
    }
    if (body.description !== undefined) {
      const cleanDescription = typeof body.description === 'string' ? body.description.trim() : '';
      if (!cleanDescription) {
        return res.status(400).json({ message: 'Description cannot be empty.' });
      }
      book.description = cleanDescription;
    }
    if (body.category !== undefined) {
      const cleanCategory = typeof body.category === 'string' ? body.category.trim() : '';
      if (!CATEGORIES.includes(cleanCategory)) {
        return res
          .status(400)
          .json({ message: `Category must be one of: ${CATEGORIES.join(', ')}` });
      }
      book.category = cleanCategory;
    }
    if (body.isbn !== undefined) {
      if (typeof body.isbn !== 'string') {
        return res.status(400).json({ message: 'ISBN must be a string.' });
      }
      book.isbn = body.isbn.trim();
    }

    if (body.formats !== undefined) {
      const parsed = parseFormats(body.formats);
      if (parsed.length === 0) {
        return res.status(400).json({ message: 'At least one format is required.' });
      }
      const invalidFormats = parsed.filter((f) => !FORMATS.includes(f));
      if (invalidFormats.length > 0) {
        return res.status(400).json({ message: `Invalid format(s): ${invalidFormats.join(', ')}` });
      }
      book.formats = parsed;
    }

    if (body.availableCopies !== undefined) {
      const parsedCopies = parseInteger(body.availableCopies, 'Available copies', { min: 0 });
      if (parsedCopies.error) {
        return res.status(400).json({ message: parsedCopies.error });
      }
      book.availableCopies = parsedCopies.value;
    }
    if (body.publishedYear !== undefined) {
      if (body.publishedYear === '' || body.publishedYear === null) {
        book.publishedYear = undefined;
      } else {
        const yearResult = parseInteger(body.publishedYear, 'Published year', {
          min: 1000,
          max: 2100,
        });
        if (yearResult.error) return res.status(400).json({ message: yearResult.error });
        book.publishedYear = yearResult.value;
      }
    }
    if (body.pages !== undefined) {
      if (body.pages === '' || body.pages === null) {
        book.pages = undefined;
      } else {
        const pagesResult = parseInteger(body.pages, 'Pages', { min: 1 });
        if (pagesResult.error) return res.status(400).json({ message: pagesResult.error });
        book.pages = pagesResult.value;
      }
    }

    if (req.file) {
      newCoverId = await uploadCoverFile(req.file, {
        uploadedBy: String(req.user._id),
        bookId: String(book._id),
      });
      book.coverImageId = newCoverId;
      book.coverContentType = req.file.mimetype;
    }

    await book.save();

    if (newCoverId && oldCoverId && String(oldCoverId) !== String(newCoverId)) {
      await deleteFileFromGridFS(oldCoverId);
    }

    res.status(200).json({ book });
  } catch (err) {
    if (newCoverId) {
      await deleteFileFromGridFS(newCoverId);
    }
    next(err);
  }
}

async function uploadBookCover(req, res, next) {
  let newCoverId = null;
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid book ID.' });
    }
    const fileError = validateCoverFile(req.file);
    if (fileError) {
      return res.status(400).json({ message: fileError });
    }

    const book = await Book.findById(id);
    if (!book) {
      return res.status(404).json({ message: 'Book not found.' });
    }

    const oldCoverId = book.coverImageId;
    newCoverId = await uploadCoverFile(req.file, {
      uploadedBy: String(req.user._id),
      bookId: String(book._id),
    });

    book.coverImageId = newCoverId;
    book.coverContentType = req.file.mimetype;
    await book.save();

    if (oldCoverId) {
      await deleteFileFromGridFS(oldCoverId);
    }

    res.status(200).json({ book });
  } catch (err) {
    if (newCoverId) {
      await deleteFileFromGridFS(newCoverId);
    }
    next(err);
  }
}

async function deleteBook(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid book ID.' });
    }

    const book = await Book.findByIdAndDelete(id);
    if (!book) {
      return res.status(404).json({ message: 'Book not found.' });
    }

    if (book.coverImageId) {
      await deleteFileFromGridFS(book.coverImageId);
    }

    res.status(200).json({ message: 'Book deleted successfully.' });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getCatalogMeta,
  getBooks,
  getBookById,
  getBookCover,
  getFileById,
  createBook,
  updateBook,
  uploadBookCover,
  deleteBook,
};
