const CATEGORIES = ['Fiction', 'Non-Fiction', 'Academic', 'Comics'];
const FORMATS = ['Hardcover', 'Paperback', 'E-Book'];

function getRentalFeePerBook() {
  const parsed = Number(process.env.RENTAL_FEE_PER_BOOK);
  return Number.isFinite(parsed) && parsed >= 0 ? Number(parsed.toFixed(2)) : 4.0;
}

function getRentalDurationDays() {
  const parsed = parseInt(process.env.RENTAL_DURATION_DAYS, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 14;
}

module.exports = {
  CATEGORIES,
  FORMATS,
  getRentalFeePerBook,
  getRentalDurationDays,
};
