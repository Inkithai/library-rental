const mongoose = require('mongoose');

let memoryServer = null;

async function connectDB() {
  const useInMemory = process.env.USE_IN_MEMORY_DB === 'true';

  if (useInMemory) {
    // Only loaded when explicitly enabled for local demos/testing without mongod
    const { MongoMemoryServer } = require('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create({
      instance: { dbName: 'library_rental' },
    });
    const uri = memoryServer.getUri('library_rental');
    await mongoose.connect(uri);
    console.log(`MongoDB connected (in-memory): ${uri}`);
    return { inMemory: true, uri };
  }

  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/library_rental';
  await mongoose.connect(uri);
  console.log(`MongoDB connected: ${mongoose.connection.host}/${mongoose.connection.name}`);
  return { inMemory: false, uri };
}

async function closeDB() {
  await mongoose.connection.close();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}

module.exports = { connectDB, closeDB };
