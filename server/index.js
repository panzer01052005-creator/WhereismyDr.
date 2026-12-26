require('dotenv').config();
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const routes = require('./routes');

if (!process.env.JWT_SECRET) throw new Error('Set JWT_SECRET before starting the server.');
const app = express();
const root = path.resolve(__dirname, '..');
app.disable('x-powered-by');
app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());
app.use('/api', routes);
const page = file => (req, res) => {
  const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  res.redirect(302, `/pages/${file}${query}`);
};
const routePages = {
  '/search': 'explore.html',
  '/specialties': 'WhereismyDr.%20specialties.html',
  '/about': 'about.html',
  '/help': 'help.html',
  '/login': 'WhereismyDr.%20sign%20in.html',
  '/register': 'WhereismyDr.%20patient%20registration.html',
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
app.get('/doctor/:doctorId', (req, res) => res.redirect(302, `/pages/doctor-public.html?doctorId=${encodeURIComponent(req.params.doctorId)}`));
app.get('/facility/:facilityId', (req, res) => res.redirect(302, `/pages/facility-public.html?facilityId=${encodeURIComponent(req.params.facilityId)}`));
app.get('/book/:doctorFacilityId', (req, res) => res.redirect(302, `/pages/WhereismyDr.%20book%20appointment.html?id=${encodeURIComponent(req.params.doctorFacilityId)}`));
app.get('/booking-success/:appointmentId', (req, res) => res.redirect(302, `/pages/WhereismyDr.%20booking%20confirmed.html?id=${encodeURIComponent(req.params.appointmentId)}`));
app.use(express.static(root, { dotfiles: 'ignore', index: 'index.html' }));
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

const port = Number(process.env.PORT) || 3000;
mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/whereismydoc')
  .then(() => app.listen(port, () => console.log(`WhereIsMyDoc listening at http://localhost:${port}`)))
  .catch(error => { console.error('MongoDB connection failed:', error.message); process.exit(1); });