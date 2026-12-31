'use strict';

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const ROOT = path.resolve(__dirname, '..');
const SITE_DIR = path.join(ROOT, 'site');
const EXPECTED_OG_IMAGE = 'https://whereismydr.panzer01052005.workers.dev/assets/og-image.png';

const REQUIRED_META = [
  /<link rel="canonical" href="https:\/\/whereismydr\.panzer01052005\.workers\.dev\/?[^"]*"/,
  /<meta property="og:site_name" content="WhereismyDr\.">/,
  /<meta property="og:type" content="website">/,
  /<meta property="og:locale" content="en_IN">/,
  /<meta property="og:title" content="[^"]+">/,
  /<meta property="og:description" content="[^"]+">/,
  /<meta property="og:url" content="https:\/\/whereismydr\.panzer01052005\.workers\.dev\/[^"]*">/,
  new RegExp(`<meta property="og:image" content="${EXPECTED_OG_IMAGE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}">`),
  /<meta property="og:image:type" content="image\/png">/,
  /<meta property="og:image:width" content="1200">/,
  /<meta property="og:image:height" content="630">/,
  /<meta property="og:image:alt" content="[^"]+">/,
  /<meta name="twitter:card" content="summary_large_image">/,
  /<meta name="twitter:title" content="[^"]+">/,
  /<meta name="twitter:description" content="[^"]+">/,
  new RegExp(`<meta name="twitter:image" content="${EXPECTED_OG_IMAGE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}">`),
  /<meta name="twitter:image:alt" content="[^"]+">/
];

const PARAMETERIZED_ONLY_PAGES = new Set([
  'doctor.html',
  'clinic.html',
  'book.html',
  'booking-confirmed.html',
  'appointments.html',
  'dashboard.html',
  'saved.html',
  'records.html',
  'settings.html',
  'onboarding.html',
  'track.html',
  'review.html',
  'clinic-dashboard.html',
  'clinic-analytics.html'
]);

test('Open Graph image asset and SEO static files exist', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'public/assets/og-image.png')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'public/robots.txt')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'public/sitemap.xml')), true);

  const robots = fs.readFileSync(path.join(ROOT, 'public/robots.txt'), 'utf8');
  assert.match(robots, /Sitemap:\s*https:\/\/whereismydr\.panzer01052005\.workers\.dev\/sitemap\.xml/);

  const sitemap = fs.readFileSync(path.join(ROOT, 'public/sitemap.xml'), 'utf8');
  assert.match(sitemap, /<loc>https:\/\/whereismydr\.panzer01052005\.workers\.dev\/<\/loc>/);
  assert.doesNotMatch(sitemap, /tmp\.now/);
});

test('all site HTML pages and root index include complete Open Graph and Twitter meta tags', () => {
  const htmlFiles = fs.readdirSync(SITE_DIR).filter((f) => f.endsWith('.html')).sort();
  assert.ok(htmlFiles.length >= 29);

  for (const file of htmlFiles) {
    const html = fs.readFileSync(path.join(SITE_DIR, file), 'utf8');
    const checks = PARAMETERIZED_ONLY_PAGES.has(file) ? REQUIRED_META.slice(1) : REQUIRED_META;
    for (const pattern of checks) {
      assert.match(html, pattern, `Expected ${pattern} in site/${file}`);
    }
    if (PARAMETERIZED_ONLY_PAGES.has(file)) {
      assert.doesNotMatch(html, /<link rel="canonical"/, `Did not expect canonical tag on dynamic/private page site/${file}`);
    }
  }

  const rootIndex = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const pattern of REQUIRED_META) {
    assert.match(rootIndex, pattern, `Expected ${pattern} in root index.html`);
  }
});
