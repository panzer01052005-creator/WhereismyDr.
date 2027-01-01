if (!process.env.VERCEL) require('dotenv').config();
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const { connectDb } = require('./db');
const routes = require('./routes');

if (!process.env.JWT_SECRET && !process.env.VERCEL) {
  throw new Error('Set JWT_SECRET before starting the server.');
}

const app = express();
const root = path.resolve(__dirname, '..');
const uploadStaticDir = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : (process.env.VERCEL ? path.join(os.tmpdir(), 'wmd-uploads') : path.resolve(process.cwd(), 'uploads'));

app.disable('x-powered-by');
app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);

function isHttpsRequest(req) {
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return Boolean(req.secure || forwarded === 'https');
}

function isLocalHost(hostHeader = '') {
  const host = String(hostHeader || '').trim().toLowerCase();
  return /^(localhost|127\.0\.0\.1|\[::1\]|::1)(:\d+)?$/.test(host);
}

app.use((req, res, next) => {
  const httpsActive = isHttpsRequest(req);
  const host = String(req.headers.host || '').trim();
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const shouldRedirectHttps = !httpsActive && (
    process.env.FORCE_HTTPS === 'true' ||
    (!isLocalHost(host) && (Boolean(process.env.VERCEL) || forwarded === 'http'))
  );
  if (shouldRedirectHttps && host && !/[\r\n/\\@?\s]/.test(host)) {
    return res.redirect(308, `https://${host}${req.originalUrl}`);
  }
  if (httpsActive || process.env.VERCEL || process.env.FORCE_HTTPS === 'true') {
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    res.setHeader('Content-Security-Policy', 'upgrade-insecure-requests');
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
const allowedOrigins = new Set(
  String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const hostOrigin = req.headers.host ? `${req.protocol}://${req.headers.host}` : '';
  if (origin && (origin === hostOrigin || allowedOrigins.has(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Requested-With,X-Guest-Key');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

// Serve static assets cleanly locally and in serverless fallback
app.get('/favicon.ico', (_req, res) => res.sendFile(path.join(root, 'assets', 'whereismydr-mark.png')));
app.use('/api/auth', (req, res, next) => {
  res.on('finish', () => console.log(`[auth] ${req.method} ${req.originalUrl} -> ${res.statusCode}`));
  next();
});
app.use(express.static(path.join(root, 'public'), { dotfiles: 'ignore' }));
app.use('/assets', express.static(path.join(root, 'assets'), { dotfiles: 'ignore' }));
app.use('/uploads', express.static(uploadStaticDir));

app.use('/api/ai', require('./ai-routes'));

// Ensure MongoDB connection is ready for API calls; serve interactive preview store on Vercel if MONGODB_URI is unset
app.use('/api', async (req, res, next) => {
  if (process.env.VERCEL && !process.env.MONGODB_URI) {
    res.setHeader('X-WMD-Storage', 'preview-memory');
    return require('./wmd-preview')(req, res, next);
  }
  try {
    await connectDb();
    next();
  } catch (err) {
    res.status(503).json({
      error: err.message || 'Database connection unavailable.',
      hint: 'Configure MONGODB_URI in your Vercel Project Environment Variables.'
    });
  }
});

app.use('/api/wmd', require('./wmd-routes'));
app.use('/api', routes);

const sitePage = (file) => (_req, res) => res.sendFile(path.join(root, 'site', file));

const v2Routes = {
  '/': 'home.html',
  '/explore': 'explore.html',
  '/symptoms': 'symptoms.html',
  '/specialties': 'specialties.html',
  '/specialties/:slug': 'specialties.html',
  '/clinics': 'clinics.html',
  '/telehealth': 'telehealth.html',
  '/doctor/:id': 'doctor.html',
  '/clinic/:id': 'clinic.html',
  '/facility/:id': 'clinic.html',
  '/book/:doctorId': 'book.html',
  '/booking/confirmed': 'booking-confirmed.html',
  '/booking/confirmed/:id': 'booking-confirmed.html',
  '/booking-success': 'booking-confirmed.html',
  '/booking-success/:id': 'booking-confirmed.html',
  '/track': 'track.html',
  '/track/:bookingId': 'track.html',
  '/emergency': 'emergency.html',
  '/pharmacies': 'pharmacies.html',
  '/compare': 'compare.html',
  '/dashboard': 'dashboard.html',
  '/dashboard/appointments': 'appointments.html',
  '/dashboard/saved': 'saved.html',
  '/dashboard/records': 'records.html',
  '/dashboard/settings': 'settings.html',
  '/review': 'review.html',
  '/review/:bookingId': 'review.html',
  '/login': 'login.html',
  '/signup': 'login.html',
  '/patient/login': 'login.html',
  '/onboarding': 'onboarding.html',
  '/for-doctors': 'for-doctors.html',
  '/partner/register': 'partner-register.html',
  '/clinic-dashboard': 'clinic-dashboard.html',
  '/clinic-dashboard/analytics': 'clinic-analytics.html',
  '/help': 'help.html',
  '/about': 'about.html',
  '/legal': 'legal.html',
  '/patient-dashboard': 'dashboard.html',
  '/my-appointments': 'appointments.html',
  '/patient-profile': 'settings.html',
  '/sign-in': 'login.html',
  '/register': 'partner-register.html',
  '/provider-overview': 'for-doctors.html',
  '/provider-registration': 'partner-register.html',
  '/reception-queue': 'clinic-dashboard.html',
  '/reviews-analytics': 'clinic-analytics.html'
};
for (const [routePath, fileName] of Object.entries(v2Routes)) {
  app.get(routePath, sitePage(fileName));
}

const page = file => (req, res) => {
  const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  res.redirect(302, `/pages/${file}${query}`);
};
const routePages = {
  '/search': 'explore.html',
  '/register-provider': 'WhereismyDr.%20provider%20registration.html',
  '/patient/dashboard': 'WhereismyDr.%20patient%20dashboard.html',
  '/patient/appointments': 'WhereismyDr.%20my%20appointments.html',
  '/patient/reviews': 'patient-reviews.html',
  '/patient/profile': 'WhereismyDr.%20patient%20profile.html',
  '/provider/dashboard': 'WhereismyDr.%20provider%20overview.html',
  '/provider/facility': 'WhereismyDr.%20facility%20profile.html',
  '/provider/departments': 'WhereismyDr.%20departments.html',
  '/provider/doctors': 'WhereismyDr.%20doctor%20roster.html',
  '/provider/staff': 'WhereismyDr.%20staff.html',
  '/provider/reception': 'WhereismyDr.%20reception%20queue.html',
  '/provider/doctor/profile': 'WhereismyDr.%20doctor%20profile.html',
  '/provider/doctor/facilities': 'WhereismyDr.%20my%20facilities.html',
  '/provider/doctor/schedule': 'WhereismyDr.%20my%20schedule.html',
  '/provider/doctor/queue': 'WhereismyDr.%20my%20queue.html',
  '/provider/doctor/stats': 'WhereismyDr.%20reviews%20and%20analytics.html',
  '/admin': 'admin-login.html',
  '/admin/login': 'admin-login.html',
  '/admin/dashboard': 'admin-dashboard.html',
  '/admin/verifications': 'admin-verifications.html',
  '/admin/catalog': 'admin-catalog.html',
  '/admin/listings': 'admin-listings.html',
  '/admin/reviews': 'admin-reviews.html',
  '/pages/login.html': 'WhereismyDr.%20sign%20in.html',
  '/pages/register.html': 'WhereismyDr.%20patient%20registration.html',
  '/pages/register-provider.html': 'WhereismyDr.%20provider%20registration.html'
};
for (const [route, file] of Object.entries(routePages)) app.get(route, page(file));

app.use('/pages', express.static(path.join(root, 'pages'), { dotfiles: 'ignore' }));
app.use((req, res) => res.status(404).json({ message: 'Not found.' }));

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
  if (error.code === 11000) return res.status(409).json({ message: 'That record already exists.' });
  if (error instanceof mongoose.Error.CastError || error.name === 'CastError') return res.status(400).json({ message: 'Invalid record identifier.' });
  if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: 'File must be 5 MB or smaller.' });
  if (error.message === 'File type not allowed') return res.status(415).json({ message: error.message });
  console.error(error);
  res.status(500).json({ message: 'An unexpected server error occurred.' });
});

app.startLocalServer = async function startLocalServer() {
  const port = Number(process.env.PORT) || 3000;
  const keyPath = process.env.SSL_KEY_PATH;
  const certPath = process.env.SSL_CERT_PATH;
  try {
    await connectDb();
    if (keyPath && certPath && fs.existsSync(keyPath) && fs.existsSync(certPath)) {
      const creds = { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
      https.createServer(creds, app).listen(port, () => console.log(`WhereismyDr. listening securely at https://localhost:${port}`));
      return;
    }
    app.listen(port, () => console.log(`WhereismyDr. listening at http://localhost:${port}`));
  } catch (error) {
    console.error('MongoDB connection failed:', error.message);
    process.exit(1);
  }
};

module.exports = app;

if (require.main === module) {
  app.startLocalServer();
}