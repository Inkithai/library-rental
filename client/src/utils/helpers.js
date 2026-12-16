export const CATEGORIES = ['Fiction', 'Non-Fiction', 'Academic', 'Comics'];
export const FORMATS = ['Hardcover', 'Paperback', 'E-Book'];

export function formatDate(date, monthStyle = 'long') {
  return new Date(date).toLocaleDateString('en-US', {
    year: 'numeric',
    month: monthStyle,
    day: 'numeric',
  });
}

export function getSafeRedirect(raw) {
  if (!raw || typeof raw !== 'string') return '/';
  if (!raw.startsWith('/') || raw.startsWith('//') || /[\\\r\n\t]/.test(raw)) return '/';
  return raw;
}
