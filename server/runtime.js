'use strict';

const os = require('os');
const path = require('path');
const rateLimit = require('express-rate-limit');

function isCloudflare() {
  return Boolean(
    process.env.CLOUDFLARE ||
    globalThis.__WMD_CLOUDFLARE__ ||
    (typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers')
  );
}

function isServerless() {
  return Boolean(process.env.VERCEL || isCloudflare());
}

function isHttpsRequest(req) {
  const host = String(req?.headers?.host || '').toLowerCase();
  const isLocalHost = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  return Boolean(
    req?.secure ||
    req?.headers?.['x-forwarded-proto'] === 'https' ||
    (!isLocalHost && isServerless() && process.env.NODE_ENV === 'production')
  );
}

function getUploadDir() {
  if (process.env.UPLOAD_DIR) return path.resolve(process.env.UPLOAD_DIR);
  if (isServerless()) return path.join(os.tmpdir(), 'wmd-uploads');
  return path.resolve(process.cwd(), 'uploads');
}

// Timer-free per-isolate store for Cloudflare Workers so module init/requests never leak intervals.
function createNoTimerStore(windowMs) {
  const hits = new Map();
  return {
    localKeys: true,
    increment(key) {
      const now = Date.now();
      let entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        entry = { totalHits: 0, resetAt: now + windowMs };
      }
      entry.totalHits += 1;
      hits.set(key, entry);
      if (hits.size > 1000) {
        for (const [k, v] of hits) {
          if (v.resetAt <= now) hits.delete(k);
        }
      }
      return { totalHits: entry.totalHits, resetTime: new Date(entry.resetAt) };
    },
    decrement(key) {
      const entry = hits.get(key);
      if (entry && entry.totalHits > 0) entry.totalHits -= 1;
    },
    resetKey(key) {
      hits.delete(key);
    },
    resetAll() {
      hits.clear();
    }
  };
}

function createRateLimiter(options) {
  if (!isCloudflare()) {
    return rateLimit(options);
  }
  const windowMs = Number(options?.windowMs) || 60 * 1000;
  return rateLimit({
    ...options,
    keyGenerator: (req) => {
      const cfIp = req.headers?.['cf-connecting-ip'];
      const fwd = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
      return cfIp || fwd || req.ip || req.socket?.remoteAddress || 'worker-client';
    },
    validate: {
      ...(options?.validate || {}),
      ip: false,
      xForwardedForHeader: false,
      trustProxy: false,
      creationStack: false
    },
    store: createNoTimerStore(windowMs)
  });
}

module.exports = {
  isCloudflare,
  isServerless,
  isHttpsRequest,
  getUploadDir,
  createRateLimiter
};
