const mongoose = require('mongoose');
const { Readable } = require('stream');
const { isValidObjectId } = require('./validation');

const BUCKET_NAME = 'bookCovers';

let bucketInstance = null;

function getBucket() {
  if (!mongoose.connection || !mongoose.connection.db) {
    throw new Error('MongoDB connection is not ready for GridFS');
  }
  // Recreate bucket if the underlying db handle changed (e.g., reconnect/tests)
  if (!bucketInstance || bucketInstance.s.db !== mongoose.connection.db) {
    bucketInstance = new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
      bucketName: BUCKET_NAME,
    });
  }
  return bucketInstance;
}

function uploadBufferToGridFS(buffer, { filename, contentType, metadata = {} }) {
  return new Promise((resolve, reject) => {
    const bucket = getBucket();
    const uploadStream = bucket.openUploadStream(filename, {
      contentType,
      metadata: { ...metadata, contentType },
    });

    const readable = Readable.from(buffer);
    readable.on('error', reject);
    uploadStream.on('error', reject);
    uploadStream.on('finish', () => {
      resolve(uploadStream.id);
    });

    readable.pipe(uploadStream);
  });
}

async function streamFileFromGridFS(fileId, res) {
  const idStr = String(fileId);
  if (!isValidObjectId(idStr)) {
    return res.status(400).json({ message: 'Invalid cover image ID.' });
  }

  const bucket = getBucket();
  const objectId = new mongoose.Types.ObjectId(idStr);
  const files = await bucket.find({ _id: objectId }).limit(1).toArray();

  if (!files || files.length === 0) {
    return res.status(404).json({ message: 'Cover image not found.' });
  }

  const file = files[0];
  const contentType =
    file.contentType || (file.metadata && file.metadata.contentType) || 'application/octet-stream';

  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', file.length);
  res.setHeader('Cache-Control', 'public, max-age=86400');

  const downloadStream = bucket.openDownloadStream(objectId);
  downloadStream.on('error', (err) => {
    console.error('GridFS download stream error:', err.message);
    if (!res.headersSent) {
      res.status(500).json({ message: 'Failed to stream cover image.' });
    } else {
      res.end();
    }
  });

  downloadStream.pipe(res);
}

async function deleteFileFromGridFS(fileId) {
  if (!fileId) return;
  const idStr = String(fileId);
  if (!isValidObjectId(idStr)) return;
  try {
    const bucket = getBucket();
    await bucket.delete(new mongoose.Types.ObjectId(idStr));
  } catch (err) {
    // Ignore "File not found" when cleaning up stale references
    if (!err.message || !err.message.includes('File not found')) {
      console.warn('GridFS delete warning:', err.message);
    }
  }
}

module.exports = {
  BUCKET_NAME,
  getBucket,
  uploadBufferToGridFS,
  streamFileFromGridFS,
  deleteFileFromGridFS,
};
