const mongoose = require('mongoose');
const { Doctor } = require('./models');
const { isCloudflare, isServerless } = require('./runtime');

let cachedPromise = global.__wmdDbPromise || null;
let seedCheckDone = global.__wmdSeedDone || false;

async function connectDb() {
  if (!isCloudflare() && mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  const uri = process.env.MONGODB_URI || (!isServerless() ? 'mongodb://127.0.0.1:27017/whereismydoc' : '');
  if (!uri) {
    throw new Error('MONGODB_URI is not configured.');
  }

  // Workers isolates cannot reuse I/O sockets created by another request unless inside a Durable Object.
  if (isCloudflare()) {
    if (mongoose.connection.readyState === 1) {
      return mongoose.connection;
    }
    await mongoose.connect(uri, {
      bufferCommands: false,
      serverSelectionTimeoutMS: 8000,
      maxPoolSize: 1
    });
  } else if (!cachedPromise) {
    cachedPromise = mongoose.connect(uri, {
      bufferCommands: false,
      serverSelectionTimeoutMS: 8000
    }).catch((err) => {
      cachedPromise = null;
      global.__wmdDbPromise = null;
      throw err;
    });
    global.__wmdDbPromise = cachedPromise;
  }

  await cachedPromise;

  if (!seedCheckDone) {
    seedCheckDone = true;
    global.__wmdSeedDone = true;
    try {
      const count = await Doctor.countDocuments({});
      if (count === 0) {
        const { runWmdSeed } = require('./wmd-seed');
        await runWmdSeed({ skipConnect: true, skipDisconnect: true });
      }
    } catch (err) {
      console.error('Auto-seed check skipped:', err.message);
    }
  }

  return mongoose.connection;
}

module.exports = { connectDb };
