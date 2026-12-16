const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

function isValidObjectId(value) {
  return typeof value === 'string' && OBJECT_ID_REGEX.test(value);
}

function parseInteger(raw, fieldLabel, { min = 0, max } = {}) {
  if (raw === '' || raw === null || raw === undefined || typeof raw === 'boolean') {
    return { error: buildIntegerError(fieldLabel, min, max) };
  }
  const num = Number(raw);
  if (!Number.isInteger(num) || num < min || (max !== undefined && num > max)) {
    return { error: buildIntegerError(fieldLabel, min, max) };
  }
  return { value: num };
}

function buildIntegerError(fieldLabel, min, max) {
  if (max !== undefined) {
    return `${fieldLabel} must be an integer between ${min} and ${max}.`;
  }
  if (min === 0) return `${fieldLabel} must be a non-negative integer.`;
  if (min === 1) return `${fieldLabel} must be a positive integer.`;
  return `${fieldLabel} must be an integer >= ${min}.`;
}

function hasValidImageSignature(buffer, mimetype) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;

  if (mimetype === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimetype === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (mimetype === 'image/webp') {
    return (
      buffer.slice(0, 4).toString('ascii') === 'RIFF' &&
      buffer.slice(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

module.exports = {
  isValidObjectId,
  parseInteger,
  hasValidImageSignature,
};
