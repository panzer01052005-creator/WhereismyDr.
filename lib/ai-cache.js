'use strict';

// Lightweight 24h TTL LRU cache with optional pluggable Redis adapter.
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MAX_ENTRIES = 500;

function normalizeCacheKey(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s₹]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

class AiCache {
  constructor(options = {}) {
    this.ttlMs = Number(options.ttlMs) > 0 ? Number(options.ttlMs) : DEFAULT_TTL_MS;
    this.maxEntries = Number(options.maxEntries) > 0 ? Number(options.maxEntries) : DEFAULT_MAX_ENTRIES;
    this.store = new Map();
    this.redis = options.redisAdapter || null;
  }

  setRedisAdapter(adapter) {
    this.redis = adapter || null;
  }

  _purgeExpired(now = Date.now()) {
    for (const [k, v] of this.store.entries()) {
      if (v.expiresAt <= now) this.store.delete(k);
    }
  }

  async get(key) {
    const k = normalizeCacheKey(key);
    if (!k) return null;

    if (this.redis && typeof this.redis.get === 'function') {
      try {
        const raw = await this.redis.get(`wmd:ai:${k}`);
        if (raw) return JSON.parse(raw);
      } catch {
        // Fall back silently to local LRU
      }
    }

    const entry = this.store.get(k);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(k);
      return null;
    }
    // Refresh LRU position
    this.store.delete(k);
    this.store.set(k, entry);
    return entry.value;
  }

  async set(key, value, ttlMs = this.ttlMs) {
    const k = normalizeCacheKey(key);
    if (!k) return;
    const ttl = Number(ttlMs) > 0 ? Number(ttlMs) : this.ttlMs;

    if (this.redis && typeof this.redis.set === 'function') {
      try {
        await this.redis.set(`wmd:ai:${k}`, JSON.stringify(value), { PX: ttl });
      } catch {
        // Continue writing to in-memory cache
      }
    }

    const now = Date.now();
    if (this.store.size >= this.maxEntries) {
      this._purgeExpired(now);
      while (this.store.size >= this.maxEntries) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey === undefined) break;
        this.store.delete(oldestKey);
      }
    }
    this.store.delete(k);
    this.store.set(k, { value, expiresAt: now + ttl });
  }

  delete(key) {
    const k = normalizeCacheKey(key);
    this.store.delete(k);
  }

  clear() {
    this.store.clear();
  }

  size() {
    this._purgeExpired();
    return this.store.size;
  }
}

const searchParseCache = new AiCache({ ttlMs: DEFAULT_TTL_MS, maxEntries: 500 });

module.exports = {
  AiCache,
  searchParseCache,
  normalizeCacheKey,
  DEFAULT_TTL_MS
};
