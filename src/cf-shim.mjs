import { createRequire } from 'node:module';
import { env } from 'cloudflare:workers';

globalThis.__WMD_CLOUDFLARE__ = true;
if (typeof globalThis.__dirname === 'undefined') globalThis.__dirname = '/';
if (typeof globalThis.__filename === 'undefined') globalThis.__filename = '/index.mjs';
if (typeof globalThis.require === 'undefined') {
  try {
    globalThis.require = createRequire('/index.mjs');
  } catch {}
}

if (typeof process !== 'undefined' && process.env) {
  process.env.CLOUDFLARE = '1';
  if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = 'production';
  }
  for (const [key, value] of Object.entries(env || {})) {
    if (typeof value === 'string' && !(key in process.env)) {
      process.env[key] = value;
    }
  }
}
