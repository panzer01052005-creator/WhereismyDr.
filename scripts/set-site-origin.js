'use strict';

const fs = require('node:fs');
const path = require('node:path');

const rawOrigin = process.argv[2] || '';
let parsed;
try {
  parsed = new URL(rawOrigin);
} catch {
  console.error('Usage: node scripts/set-site-origin.js https://your-host.example');
  process.exit(1);
}

const nextOrigin = parsed.origin;
const root = path.resolve(__dirname, '..');
const originPattern = /https:\/\/[a-z0-9.-]+(?:vercel\.app|workers\.dev|[a-z0-9.-]+\.[a-z]{2,})/gi;

function replaceOrigin(content, currentPattern) {
  return content.replace(currentPattern, nextOrigin);
}

const robotsPath = path.join(root, 'public/robots.txt');
const sitemapPath = path.join(root, 'public/sitemap.xml');
const pincodePath = path.join(root, 'lib/pincode-lookup.js');
const seoTestPath = path.join(root, 'tests/seo-og.test.js');
const rootIndexPath = path.join(root, 'index.html');

const existingRobots = fs.readFileSync(robotsPath, 'utf8');
const match = existingRobots.match(/Sitemap:\s*(https:\/\/[^\s/]+)\/sitemap\.xml/i);
const oldOrigin = match ? match[1] : 'https://whereismydr.vercel.app';
if (oldOrigin === nextOrigin) {
  console.log(`Origin already set to ${nextOrigin}`);
  process.exit(0);
}

const escapedOld = oldOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactOldRe = new RegExp(escapedOld, 'g');
const escapedOldRegexSrc = oldOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\\\$&');

const targets = [
  robotsPath,
  sitemapPath,
  pincodePath,
  rootIndexPath,
  ...fs.readdirSync(path.join(root, 'site'))
    .filter((f) => f.endsWith('.html'))
    .map((f) => path.join(root, 'site', f))
];

for (const filePath of targets) {
  const src = fs.readFileSync(filePath, 'utf8');
  const updated = replaceOrigin(src, exactOldRe);
  if (updated !== src) {
    fs.writeFileSync(filePath, updated, 'utf8');
  }
}

// Update regex patterns and URL string inside tests/seo-og.test.js
let testSrc = fs.readFileSync(seoTestPath, 'utf8');
testSrc = testSrc.replaceAll(oldOrigin, nextOrigin);
const oldHost = new URL(oldOrigin).host.replace(/\./g, '\\.');
const nextHost = parsed.host.replace(/\./g, '\\.');
testSrc = testSrc.replaceAll(oldHost, nextHost);
fs.writeFileSync(seoTestPath, testSrc, 'utf8');

console.log(`Updated ${targets.length + 1} files from ${oldOrigin} -> ${nextOrigin}`);
