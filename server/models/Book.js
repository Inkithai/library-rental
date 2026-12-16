const mongoose = require('mongoose');
const { CATEGORIES, FORMATS, getRentalFeePerBook } = require('../config/constants');

const bookSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Book title is required'],
      trim: true,
      maxlength: [200, 'Title cannot exceed 200 characters'],
    },
    author: {
      type: String,
      required: [true, 'Author is required'],
      trim: true,
      maxlength: [150, 'Author cannot exceed 150 characters'],
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
      trim: true,
      maxlength: [2000, 'Description cannot exceed 2000 characters'],
    },
    // References a file stored in MongoDB GridFS (bucket: "bookCovers"), never an external URL
    coverImageId: {
      type: mongoose.Schema.Types.ObjectId,
      required: [true, 'Cover image (GridFS file ID) is required'],
    },
    coverContentType: {
      type: String,
      default: 'image/png',
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      enum: {
        values: CATEGORIES,
        message: `Category must be one of: ${CATEGORIES.join(', ')}`,
      },
    },
    formats: {
      type: [
        {
          type: String,
          enum: {
            values: FORMATS,
            message: `Format must be one of: ${FORMATS.join(', ')}`,
          },
        },
      ],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'At least one format is required',
      },
    },
    availableCopies: {
      type: Number,
      required: [true, 'Available copies count is required'],
      min: [0, 'Available copies cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'Available copies must be a whole number',
      },
      default: 1,
    },
    isbn: {
      type: String,
      trim: true,
      default: '',
    },
    publishedYear: {
      type: Number,
      min: [1000, 'Invalid published year'],
      max: [2100, 'Invalid published year'],
    },
    pages: {
      type: Number,
      min: [1, 'Pages must be at least 1'],
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.coverUrl = `/api/books/${ret._id}/cover?v=${ret.coverImageId}`;
        ret.rentalFee = getRentalFeePerBook();
        ret.isAvailable = ret.availableCopies > 0;
        return ret;
      },
    },
  }
);

bookSchema.index({ category: 1, availableCopies: 1 });
bookSchema.index({ title: 1, author: 1 });

module.exports = mongoose.model('Book', bookSchema);
