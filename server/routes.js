const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const {
  User, Facility, Department, Doctor, DoctorFacility, FacilityStaff, Appointment,
  SlotHold, Review, Specialty, Symptom, City, Leave, Counter
} = require('./models');
const { authenticate, allow, signIn, facilityAccess } = require('./auth');
const { isValidIndianPincode, lookupIndianPincode } = require('../lib/pincode-lookup');

const router = express.Router();
const os = require('os');
const uploads = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : (process.env.VERCEL ? path.join(os.tmpdir(), 'wmd-uploads') : path.resolve('uploads'));
try { fs.mkdirSync(uploads, { recursive: true }); } catch {}
const upload = multer({
  dest: uploads,
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
  fileFilter: (req, file, done) => done(null, ['application/pdf', 'image/jpeg', 'image/png'].includes(file.mimetype))
});
router.post('/auth/me/deletion-request', authenticate, async (req, res, next) => {
  try {
    req.user.deletionRequestedAt = new Date();
    await req.user.save();
    res.json({ requested: true });
  } catch (error) {
    next(error);
  }
});
const authLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  validate: { xForwardedForHeader: false, trustProxy: false }
});
const idOk = value => mongoose.isValidObjectId(value);
const publicDoctor = d => ({
  id: d.id, name: d.userId?.name, email: d.userId?.email, phone: d.userId?.phone, specialty: d.specialty || d.specialtyId?.name,
  licenseNumber: d.licenseNumber, degrees: d.degrees, experienceYears: d.experienceYears, bio: d.bio,
  languages: d.languages, gender: d.gender, photo: d.photo, verified: d.verified, status: d.status,
  ratingAverage: d.ratingAverage, ratingCount: d.ratingCount
});
const publicFacility = f => ({
  id: f.id, name: f.name, type: f.type, address: f.address, locality: f.locality, city: f.city,
  pincode: f.pincode, lat: f.location?.coordinates?.[1], lng: f.location?.coordinates?.[0], phone: f.phone,
  website: f.website, description: f.description, verified: f.verified, status: f.status,
  emergency24x7: f.emergency24x7, ambulancePhone: f.ambulancePhone, insurance: f.insurance,
  amenities: f.amenities, photos: f.photos, hours: f.hours, featured: f.featured
});
const facilityFor = async user => {
  const entries = await FacilityStaff.find({ userId: user.id, status: 'active' }).populate('facilityId');
  const output = entries.filter(x => x.facilityId).map(x => ({ ...publicFacility(x.facilityId), role: user.role === 'solo_doctor' ? 'solo' : x.role }));
  if (user.role === 'solo_doctor' || user.role === 'doctor') {
    const doctor = await Doctor.findOne({ userId: user.id });
    const links = doctor ? await DoctorFacility.find({ doctorId: doctor.id, status: 'active' }).populate('facilityId') : [];
    const role = user.role === 'solo_doctor' ? 'solo' : 'doctor';
    links.forEach(x => { if (x.facilityId && !output.some(f => f.id === x.facilityId.id)) output.push({ ...publicFacility(x.facilityId), role }); });
  }
  return output;
};
const slotKey = (facilityLink, date, slot) => `${facilityLink}:${date}:${slot}`;
const fail = (res, status, message) => res.status(status).json({ message });
const populateAppointment = query => query.populate({ path: 'doctorFacilityId', populate: [{ path: 'doctorId', populate: { path: 'userId', select: 'name' } }, { path: 'facilityId' }, { path: 'departmentId' }] });
const uiAppointment = a => {
  const link = a.doctorFacilityId;
  return {
    id: a.id, bookingId: a.id, tokenNo: a.tokenNo, doctorFacilityId: link?.id,
    doctorId: link?.id, doctorName: link?.doctorId?.userId?.name, facilityName: link?.facilityId?.name,
    facility: link?.facilityId && publicFacility(link.facilityId), roomNo: link?.roomNo, department: link?.departmentId?.name,
    date: a.appointmentDate, slot: a.timeSlot, status: a.status === 'confirmed' ? 'booked' : a.status,
    patientName: a.patientSnapshot?.name, age: a.patientSnapshot?.age, gender: a.patientSnapshot?.gender,
    phone: a.patientSnapshot?.phone, familyMember: a.patientSnapshot?.relation !== 'Self',
    payment: a.paymentMethod === 'online' ? 'Paid online' : 'Pay at clinic', paid: a.paymentMethod === 'online',
    source: a.source === 'walk_in' ? 'walk_in' : 'online', symptoms: a.reason, checkedInAt: a.checkedInAt
  };
};

router.get('/health', (req, res) => res.json({ status: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' }));

router.post('/auth/register', authLimit, async (req, res, next) => {
  try {
    const rawName = String(req.body.name || '').trim();
    const rawEmail = String(req.body.email || '').trim().toLowerCase();
    const rawPhone = String(req.body.phone || '').trim();
    const digits = rawPhone.replace(/\D/g, '');
    const password = String(req.body.password || '');
    const rawPincode = String(req.body.pincode || '').trim();
    let city = String(req.body.city || '').trim();
    const acceptedTerms = req.body.acceptedTerms === true;

    if (rawPincode && !isValidIndianPincode(rawPincode)) {
      return fail(res, 400, 'Enter a valid 6-digit Indian PIN code.');
    }
    if (!city && rawPincode) {
      const resolvedPin = await lookupIndianPincode(rawPincode);
      if (resolvedPin?.city) city = resolvedPin.city;
    }
    if (!city) city = 'Meerut';

    if (rawName.length < 2) return fail(res, 400, 'Enter your full name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) return fail(res, 400, 'Enter a valid email address.');
    if (digits.length < 10) return fail(res, 400, 'Enter a valid 10-digit mobile number.');
    if (password.length < 8) return fail(res, 400, 'Password must be at least 8 characters long.');
    if (!acceptedTerms) return fail(res, 400, 'Accept the Terms and Privacy Policy to create an account.');
    if (await User.exists({ $or: [{ email: rawEmail }, { phone: rawPhone }] })) {
      return fail(res, 409, 'An account already uses this email or phone.');
    }

    const requireOtp = process.env.OTP_PROVIDER_ENABLED === 'true';
    const user = await User.create({
      name: rawName,
      email: rawEmail,
      phone: rawPhone,
      city,
      ...(rawPincode ? { pincode: rawPincode } : {}),
      passwordHash: await bcrypt.hash(password, 12),
      role: 'patient',
      status: requireOtp ? 'pending' : 'active'
    });

    if (requireOtp) {
      const otp = String(crypto.randomInt(100000, 1000000));
      otpStore.set(`register:${user.id}`, { otp, expires: Date.now() + 5 * 60 * 1000 });
      return res.status(201).json({ requiresOtp: true, message: 'Verification code sent.' });
    }

    signIn(res, user, req);
    res.status(201).json({
      requiresOtp: false,
      role: user.role,
      user: { id: user.id, name: user.name, email: user.email, phone: user.phone, city: user.city, pincode: user.pincode || null, role: user.role }
    });
  } catch (error) { next(error); }
});

const otpStore = new Map();
router.post('/auth/verify-otp', authLimit, async (req, res, next) => {
  try {
    const { email, phone, otp } = req.body;
    const user = await User.findOne({ $or: [{ email: String(email || '').toLowerCase() }, { phone }] });
    if (!user) return fail(res, 400, 'Invalid or expired code.');
    const saved = otpStore.get(`register:${user.id}`);
    if (!saved || saved.expires < Date.now() || saved.otp !== otp) return fail(res, 400, 'Invalid or expired code.');
    user.status = 'active'; await user.save(); otpStore.delete(`register:${user.id}`); signIn(res, user, req);
    res.json({ role: user.role, user: { id: user.id, name: user.name, role: user.role } });
  } catch (error) { next(error); }
});

router.post('/auth/login', authLimit, async (req, res, next) => {
  try {
    const rawId = String(req.body.identifier || req.body.email || req.body.phone || '').trim();
    const password = req.body.password;
    const normalized = rawId.toLowerCase();
    const user = await User.findOne({ $or: [{ email: normalized }, { phone: rawId }] });
    if (!user || !(await bcrypt.compare(password || '', user.passwordHash))) return fail(res, 401, 'Email or password is incorrect.');
    if (user.status !== 'active') return fail(res, 403, 'This account is pending review or suspended.');
    signIn(res, user, req);
    res.json({ role: user.role, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  } catch (error) { next(error); }
});

router.post('/auth/otp/send', authLimit, async (req, res, next) => {
  try {
    const rawId = req.body.identifier || req.body.email || req.body.phone || '';
    const identifier = String(rawId).toLowerCase();
    const user = await User.findOne({ $or: [{ email: identifier }, { phone: rawId }] });
    if (!user || user.status !== 'active') return fail(res, 401, 'No active account matches that identifier.');
    const otp = String(crypto.randomInt(100000, 1000000));
    otpStore.set(`login:${user.id}`, { otp, expires: Date.now() + 5 * 60 * 1000 });
    res.json({ message: 'Verification code sent.' });
  } catch (error) { next(error); }
});

router.post('/auth/otp/verify', authLimit, async (req, res, next) => {
  try {
    const rawId = req.body.identifier || req.body.email || req.body.phone || '';
    const identifier = String(rawId).toLowerCase();
    const user = await User.findOne({ $or: [{ email: identifier }, { phone: rawId }] });
    const saved = user && otpStore.get(`login:${user.id}`);
    if (!saved || saved.expires < Date.now() || saved.otp !== req.body.otp) return fail(res, 401, 'Invalid or expired code.');
    otpStore.delete(`login:${user.id}`); signIn(res, user, req);
    res.json({ role: user.role, user: { id: user.id, name: user.name, role: user.role } });
  } catch (error) { next(error); }
});

router.post('/auth/forgot-password', authLimit, async (req, res) => res.json({ message: 'If an account exists, password reset instructions will be sent.' }));
router.all('/auth/logout', (req, res) => {
  const isHttps = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.VERCEL);
  res.clearCookie('wimd_session', { httpOnly: true, sameSite: 'lax', secure: isHttps, path: '/' });
  res.clearCookie('wmd_auth', { sameSite: 'lax', secure: isHttps, path: '/' });
  res.clearCookie('wmd_preview_user', { sameSite: 'lax', secure: isHttps, path: '/' });
  if (req.method === 'GET' && req.query.next && String(req.query.next).startsWith('/')) {
    return res.redirect(String(req.query.next));
  }
  res.json({ ok: true, message: 'Signed out.' });
});
router.get('/auth/me', authenticate, async (req, res, next) => {
  try {
    const doctor = await Doctor.findOne({ userId: req.user.id });
    res.json({ id: req.user.id, name: req.user.name, email: req.user.email, phone: req.user.phone, city: req.user.city, pincode: req.user.pincode, gender: req.user.gender, dateOfBirth: req.user.dateOfBirth, preferences: req.user.preferences, role: req.user.role, doctorId: doctor?.id, facilities: await facilityFor(req.user) });
  } catch (error) { next(error); }
});
router.patch('/auth/me', authenticate, async (req, res, next) => {
  try {
    const allowed = ['name', 'city', 'pincode', 'gender', 'dateOfBirth'];
    const update = Object.fromEntries(Object.entries(req.body).filter(([key]) => allowed.includes(key)));
    if (req.body.preferences && typeof req.body.preferences === 'object') {
      update.preferences = Object.fromEntries(Object.entries(req.body.preferences).filter(([key]) => ['sms', 'email', 'liveToken', 'scheduleChanges'].includes(key)).map(([key, value]) => [key, Boolean(value)]));
    }
    const user = await User.findByIdAndUpdate(req.user.id, { $set: update }, { returnDocument: "after", runValidators: true });
    res.json({ id: user.id, name: user.name, email: user.email, phone: user.phone, city: user.city, gender: user.gender, dateOfBirth: user.dateOfBirth, preferences: user.preferences, role: user.role });
  } catch (error) { next(error); }
});
router.patch('/auth/change-password', authenticate, async (req, res, next) => {
  try {
    if (!req.body.currentPassword || !req.body.newPassword || req.body.newPassword.length < 8) return fail(res, 400, 'Enter your current password and a new password of at least 8 characters.');
    if (!(await bcrypt.compare(req.body.currentPassword, req.user.passwordHash))) return fail(res, 401, 'Current password is incorrect.');
    req.user.passwordHash = await bcrypt.hash(req.body.newPassword, 12); await req.user.save(); res.json({ changed: true });
  } catch (error) { next(error); }
});
router.post('/auth/me/phone/send', authenticate, authLimit, async (req, res, next) => {
  try {
    const phone = String(req.body.phone || '').replace(/[\s-]/g, '');
    if (!/^(?:\+?91)?[6-9]\d{9}$/.test(phone)) return fail(res, 400, 'Enter a valid 10-digit mobile number.');
    const normalized = phone.startsWith('+') ? phone : phone.startsWith('91') ? `+${phone}` : `+91${phone}`;
    if (await User.exists({ phone: normalized, _id: { $ne: req.user.id } })) return fail(res, 409, 'That mobile number is already in use.');
    const otp = String(crypto.randomInt(100000, 1000000));
    otpStore.set(`phone:${req.user.id}`, { otp, phone: normalized, expires: Date.now() + 5 * 60 * 1000 });
    res.json({ message: 'Verification code sent.' });
  } catch (error) { next(error); }
});
router.post('/auth/me/phone/verify', authenticate, authLimit, async (req, res, next) => {
  try {
    const saved = otpStore.get(`phone:${req.user.id}`);
    if (!saved || saved.expires < Date.now() || saved.otp !== req.body.otp) return fail(res, 400, 'Invalid or expired code.');
    req.user.phone = saved.phone; await req.user.save(); otpStore.delete(`phone:${req.user.id}`);
    res.json({ phone: req.user.phone, verified: true });
  } catch (error) { next(error); }
});
router.get('/users/family-members', authenticate, allow('patient'), (req, res) => res.json(req.user.familyMembers));
router.post('/users/family-members', authenticate, allow('patient'), async (req, res, next) => {
  try { req.user.familyMembers.push({ name: req.body.name, relation: req.body.relation, age: req.body.age, dateOfBirth: req.body.dateOfBirth, gender: req.body.gender, phone: req.body.phone }); await req.user.save(); res.status(201).json(req.user.familyMembers.at(-1)); } catch (error) { next(error); }
});
router.patch('/users/family-members/:id', authenticate, allow('patient'), async (req, res, next) => {
  try { const member = req.user.familyMembers.id(req.params.id); if (!member) return fail(res, 404, 'Family member not found.'); for (const key of ['name', 'relation', 'age', 'dateOfBirth', 'gender', 'phone']) if (req.body[key] !== undefined) member[key] = req.body[key]; await req.user.save(); res.json(member); } catch (error) { next(error); }
});
router.delete('/users/family-members/:id', authenticate, allow('patient'), async (req, res, next) => {
  try { req.user.familyMembers.pull({ _id: req.params.id }); await req.user.save(); res.json({ deleted: true }); } catch (error) { next(error); }
});

router.post('/auth/register-provider', authLimit, upload.fields([{ name: 'certificate', maxCount: 1 }, { name: 'licenseDocument', maxCount: 1 }]), async (req, res, next) => {
  try {
    const b = req.body;
    if (!b.name || !b.email || !b.phone || !b.password || b.password.length < 8) return fail(res, 400, 'Complete account details are required.');
    if (b.acceptedTerms !== 'true') return fail(res, 400, 'Accept the terms and privacy policy to register.');
    if (await User.exists({ $or: [{ email: b.email.toLowerCase() }, { phone: b.phone }] })) return fail(res, 409, 'An account already uses this email or phone.');
    const doctorType = b.accountType === 'doctor';
    const hasDoctorProfile = doctorType || Boolean(req.files?.licenseDocument?.[0]);
    if (!['doctor', 'hospital', 'clinic'].includes(b.accountType)) return fail(res, 400, 'Choose a valid provider account type.');
    if (!doctorType && !req.files?.certificate?.[0]) return fail(res, 400, 'A facility certificate is required.');
    if (doctorType && !req.files?.licenseDocument?.[0]) return fail(res, 400, 'A medical license document is required.');
    if (!doctorType && (!b.fname || !b.addr || !b.city || !b.pin || !b.fphone)) return fail(res, 400, 'Complete the facility name, address, city, pincode, and phone.');
    const latitude = Number(b.lat), longitude = Number(b.lng);
    if (!doctorType && (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180)) return fail(res, 400, 'Enter a valid facility map location.');
    const user = await User.create({ name: b.name, email: b.email, phone: b.phone, passwordHash: await bcrypt.hash(b.password, 12), role: doctorType ? 'doctor' : (hasDoctorProfile ? 'solo_doctor' : 'facility_admin'), status: 'active' });
    let facility;
    if (!doctorType) {
      facility = await Facility.create({ name: b.fname, type: b.accountType, address: b.addr, city: b.city, pincode: b.pin, phone: b.fphone, ownerUserId: user.id, status: 'pending', verificationDocuments: req.files?.certificate ? [req.files.certificate[0].filename] : [] , location: { type: 'Point', coordinates: [longitude, latitude] } });
      await FacilityStaff.create({ userId: user.id, facilityId: facility.id, role: 'admin' });
    }
    let doctor;
    if (hasDoctorProfile) {
      doctor = await Doctor.create({ userId: user.id, licenseNumber: b.lic, issuingCouncil: b.council, specialty: b.spec, degrees: String(b.deg || '').split(',').map(x => x.trim()).filter(Boolean), experienceYears: Number(b.exp) || 0, licenseDocument: req.files?.licenseDocument?.[0]?.filename, status: 'pending' });
    }
    if (doctor && facility) await DoctorFacility.create({ doctorId: doctor.id, facilityId: facility.id, status: 'active' });
    if (doctor && b.joinFacilityId && idOk(b.joinFacilityId)) await DoctorFacility.create({ doctorId: doctor.id, facilityId: b.joinFacilityId, status: 'requested' });
    res.status(201).json({ ticketId: `WMD-${user.id.slice(-8).toUpperCase()}`, status: 'pending' });
  } catch (error) { next(error); }
});

router.get('/search/facilities-mini', async (req, res, next) => {
  try {
    const q = String(req.query.q || '');
    const list = await Facility.find({ status: 'active', name: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).limit(8).select('name city type location');
    res.json(list.map(f => ({ id: f.id, name: f.name, city: f.city, type: f.type, lat: f.location.coordinates[1], lng: f.location.coordinates[0] })));
  } catch (error) { next(error); }
});
router.get('/search/specialties', async (req, res, next) => {
  try { res.json(await Specialty.find({ active: true }).sort('name')); } catch (error) { next(error); }
});
router.get('/search/home', async (req, res, next) => {
  try {
    const [specialties, facilities] = await Promise.all([Specialty.find({ active: true }).limit(8), Facility.find({ status: 'active', verified: true, ...(req.query.city ? { city: new RegExp(`^${req.query.city}$`, 'i') } : {}) }).sort({ featured: -1 }).limit(8)]);
    res.json({ specialties, facilities: facilities.map(publicFacility) });
  } catch (error) { next(error); }
});
router.get('/search', async (req, res, next) => {
  try {
    const text = String(req.query.q || req.query.symptom || '');
    const searchRegex = new RegExp(escapeRegex(text), 'i');
    const symptom = text ? await Symptom.findOne({ $or: [{ name: searchRegex }, { keywords: searchRegex }] }).populate('specialtyId') : null;
    const doctorFilter = { verified: true, status: 'active' };
    if (req.query.gender) doctorFilter.gender = req.query.gender;
    if (req.query.specialty || symptom?.specialtyId) doctorFilter.specialty = new RegExp(escapeRegex(req.query.specialty || symptom.specialtyId.name), 'i');
    const doctors = await Doctor.find(doctorFilter).populate('userId', 'name').limit(100);
    const matchingDoctors = text && !symptom && !req.query.specialty ? doctors.filter(d => searchRegex.test(`${d.userId?.name || ''} ${d.specialty || ''} ${d.bio || ''}`)) : doctors;
    const doctorIds = matchingDoctors.map(d => d.id);
    const links = await DoctorFacility.find({ doctorId: { $in: doctorIds }, status: 'active' }).populate('facilityId departmentId');
    const city = req.query.city;
    const facilities = links.filter(link => link.facilityId?.status === 'active' && link.facilityId.verified && (!city || link.facilityId.city.toLowerCase() === city.toLowerCase()) && (!req.query.facilityType || link.facilityId.type === req.query.facilityType) && (req.query.minFee == null || link.consultationFee >= Number(req.query.minFee)) && (req.query.maxFee == null || link.consultationFee <= Number(req.query.maxFee)));
    const results = facilities.map(link => ({ ...publicDoctor(matchingDoctors.find(d => d.id === link.doctorId.toString())), doctorFacilityId: link.id, consultationFee: link.consultationFee, roomNo: link.roomNo, department: link.departmentId?.name, facility: publicFacility(link.facilityId) }));
    res.json({ doctors: results, facilities: (await Facility.find({ status: 'active', verified: true, ...(city ? { city: new RegExp(`^${city}$`, 'i') } : {}) })).map(publicFacility), suggestedSpecialty: symptom?.specialtyId?.name || null, total: results.length });
  } catch (error) { next(error); }
});

router.get('/doctors/me', authenticate, allow('doctor', 'solo_doctor'), async (req, res, next) => {
  try { const d = await Doctor.findOne({ userId: req.user.id }).populate('userId', 'name email phone'); if (!d) return fail(res, 404, 'Doctor profile not found.'); res.json({ ...publicDoctor(d), user: d.userId, name: d.userId.name, licenseNo: d.licenseNumber, council: d.issuingCouncil, experience: d.experienceYears, verificationStatus: d.verified ? 'verified' : 'pending', issuingCouncil: d.issuingCouncil, status: d.status }); } catch (error) { next(error); }
});
router.patch('/doctors/me', authenticate, allow('doctor', 'solo_doctor'), async (req, res, next) => {
  try {
    const aliases = { experience: 'experienceYears', licenseNo: 'licenseNumber', council: 'issuingCouncil' };
    const allowed = ['specialty', 'experienceYears', 'bio', 'languages', 'gender', 'degrees', 'licenseNumber', 'issuingCouncil'];
    const update = Object.fromEntries(Object.entries(req.body).map(([key, value]) => [aliases[key] || key, value]).filter(([key]) => allowed.includes(key)));
    if (typeof update.degrees === 'string') update.degrees = update.degrees.split(',').map(x => x.trim()).filter(Boolean);
    const existing = await Doctor.findOne({ userId: req.user.id });
    if (['licenseNumber', 'issuingCouncil', 'specialty'].some(key => update[key] !== undefined && update[key] !== existing?.[key])) update.verified = false;
    const d = await Doctor.findOneAndUpdate({ userId: req.user.id }, { $set: update }, { returnDocument: "after", runValidators: true }).populate('userId', 'name');
    if (!d) return fail(res, 404, 'Doctor profile not found.');
    if (req.body.name) await User.updateOne({ _id: req.user.id }, { $set: { name: req.body.name } });
    res.json({ ...publicDoctor(d), name: req.body.name || d.userId.name, licenseNo: d.licenseNumber, council: d.issuingCouncil, experience: d.experienceYears, verificationStatus: d.verified ? 'verified' : 'pending' });
  } catch (error) { next(error); }
});
router.post('/doctors/me/photo', authenticate, allow('doctor', 'solo_doctor'), upload.single('photo'), async (req, res, next) => {
  try { if (!req.file) return fail(res, 400, 'Choose a PNG, JPG, or PDF up to 5 MB.'); const d = await Doctor.findOneAndUpdate({ userId: req.user.id }, { photo: req.file.filename }, { returnDocument: "after" }); res.json({ photo: d.photo }); } catch (error) { next(error); }
});
router.post('/doctors/me/documents', authenticate, allow('doctor', 'solo_doctor'), upload.any(), async (req, res, next) => {
  try { const file = req.files?.[0]; if (!file) return fail(res, 400, 'Choose a document up to 5 MB.'); const d = await Doctor.findOneAndUpdate({ userId: req.user.id }, { licenseDocument: file.filename, status: 'pending', verified: false }, { returnDocument: "after" }); res.json({ status: d.status }); } catch (error) { next(error); }
});

router.get('/doctors/me/facilities', authenticate, allow('doctor', 'solo_doctor'), async (req, res, next) => {
  try { const d = await Doctor.findOne({ userId: req.user.id }); if (!d) return res.json([]); const links = await DoctorFacility.find({ doctorId: d.id }).populate('facilityId departmentId'); res.json(links.filter(l => l.facilityId).map(l => ({ id: l.id, facilityId: l.facilityId.id, facilityName: l.facilityId.name, name: l.facilityId.name, type: l.facilityId.type, address: l.facilityId.address, city: l.facilityId.city, status: l.status, fee: l.consultationFee, consultationFee: l.consultationFee, roomNo: l.roomNo, departmentId: l.departmentId?.id, department: l.departmentId?.name, note: l.note }))); } catch (error) { next(error); }
});
router.post('/doctors/me/facilities/request', authenticate, allow('doctor', 'solo_doctor'), async (req, res, next) => {
  try { const doctor = await Doctor.findOne({ userId: req.user.id }); if (!doctor || !idOk(req.body.facilityId)) return fail(res, 400, 'Choose a valid facility.'); const link = await DoctorFacility.findOneAndUpdate({ doctorId: doctor.id, facilityId: req.body.facilityId }, { $setOnInsert: { status: 'requested', note: req.body.note || '' } }, { upsert: true, returnDocument: "after", runValidators: true }); res.status(201).json(link); } catch (error) { next(error); }
});
router.patch('/doctors/me/facilities/:linkId/respond', authenticate, allow('doctor', 'solo_doctor'), async (req, res, next) => {
  try { const doctor = await Doctor.findOne({ userId: req.user.id }); const link = await DoctorFacility.findOne({ _id: req.params.linkId, doctorId: doctor?.id, status: 'invited' }); if (!link) return fail(res, 404, 'Invitation not found.'); link.status = req.body.action === 'accept' ? 'active' : 'rejected'; await link.save(); res.json(link); } catch (error) { next(error); }
});
router.delete('/doctors/me/facilities/:linkId', authenticate, allow('doctor', 'solo_doctor'), async (req, res, next) => {
  try { const doctor = await Doctor.findOne({ userId: req.user.id }); const link = await DoctorFacility.findOneAndUpdate({ _id: req.params.linkId, doctorId: doctor?.id, status: { $in: ['requested', 'active'] } }, { status: 'inactive' }, { returnDocument: "after" }); if (!link) return fail(res, 404, 'Facility link not found.'); res.json(link); } catch (error) { next(error); }
});

router.get('/facilities/:facilityId', async (req, res, next) => {
  try {
    const facility = await Facility.findOne({ _id: req.params.facilityId, verified: true, status: 'active' });
    if (!facility) return fail(res, 404, 'Listing unavailable.');
    const departments = facility.type === 'hospital' ? await Department.find({ facilityId: facility.id, active: true }) : [];
    const links = await DoctorFacility.find({ facilityId: facility.id, status: 'active' }).populate({ path: 'doctorId', match: { verified: true, status: 'active' }, populate: { path: 'userId', select: 'name' } }).populate('departmentId');
    res.json({ ...publicFacility(facility), departments, doctors: links.filter(l => l.doctorId).map(l => ({ ...publicDoctor(l.doctorId), doctorFacilityId: l.id, department: l.departmentId?.name, roomNo: l.roomNo, consultationFee: l.consultationFee })) });
  } catch (error) { next(error); }
});
router.get('/doctors/:doctorId', async (req, res, next) => {
  try {
    if (!idOk(req.params.doctorId)) return fail(res, 404, 'Doctor not found.');
    const doctor = await Doctor.findOne({ _id: req.params.doctorId, verified: true, status: 'active' }).populate('userId', 'name');
    if (!doctor) return fail(res, 404, 'Doctor not found.');
    const links = await DoctorFacility.find({ doctorId: doctor.id, status: 'active' }).populate('facilityId departmentId');
    const reviews = await Review.find({ doctorId: doctor.id, status: 'visible' }).sort({ createdAt: -1 }).limit(50);
    res.json({ ...publicDoctor(doctor), facilities: links.filter(x => x.facilityId?.verified && x.facilityId.status === 'active').map(x => ({ id: x.id, consultationFee: x.consultationFee, roomNo: x.roomNo, department: x.departmentId?.name, facility: publicFacility(x.facilityId) })), reviews });
  } catch (error) { next(error); }
});
router.get('/doctors/:doctorId/slots', async (req, res, next) => {
  try {
    const { facilityId, date } = req.query;
    const link = await DoctorFacility.findOne({ _id: facilityId, doctorId: req.params.doctorId, status: 'active' });
    if (!link || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return fail(res, 400, 'Choose a valid facility and date.');
    const weekday = new Date(`${date}T12:00:00`).getDay();
    const schedule = link.weeklySchedule.filter(s => s.dayOfWeek === weekday);
    const slots = [];
    for (const shift of schedule) {
      let minutes = toMinutes(shift.startTime), end = toMinutes(shift.endTime);
      while (minutes + shift.slotDurationMins <= end && slots.length < 80) { slots.push(toTime(minutes)); minutes += shift.slotDurationMins; }
    }
    const booked = await Appointment.find({ doctorFacilityId: link.id, appointmentDate: date, status: { $in: ['confirmed', 'checked_in', 'in_consultation'] } }).select('timeSlot');
    const holds = await SlotHold.find({ doctorFacilityId: link.id, appointmentDate: date, expiresAt: { $gt: new Date() } }).select('timeSlot');
    const unavailable = new Set([...booked, ...holds].map(x => x.timeSlot));
    res.json({ slots: slots.filter(s => !unavailable.has(s)), date });
  } catch (error) { next(error); }
});

router.get('/facilities/:facilityId/departments', async (req, res, next) => {
  try { const facility = await Facility.findById(req.params.facilityId); if (!facility) return fail(res, 404, 'Facility not found.'); if (facility.type !== 'hospital') return res.json([]); res.json(await Department.find({ facilityId: facility.id }).sort('name')); } catch (error) { next(error); }
});
router.post('/facilities/:facilityId/departments', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, async (req, res, next) => {
  try { const facility = await Facility.findById(req.params.facilityId); if (!facility || facility.type !== 'hospital') return fail(res, 400, 'Departments are only available for hospitals.'); const d = await Department.create({ facilityId: facility.id, name: req.body.name, floorOrWing: req.body.floorOrWing, description: req.body.description }); res.status(201).json(d); } catch (error) { next(error); }
});
router.patch('/facilities/:facilityId/departments/:departmentId', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, async (req, res, next) => {
  try { const d = await Department.findOneAndUpdate({ _id: req.params.departmentId, facilityId: req.params.facilityId }, { $set: req.body }, { returnDocument: "after", runValidators: true }); if (!d) return fail(res, 404, 'Department not found.'); res.json(d); } catch (error) { next(error); }
});
router.delete('/facilities/:facilityId/departments/:departmentId', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, async (req, res, next) => {
  try { await DoctorFacility.updateMany({ facilityId: req.params.facilityId, departmentId: req.params.departmentId }, { $set: { departmentId: null } }); const d = await Department.findOneAndDelete({ _id: req.params.departmentId, facilityId: req.params.facilityId }); if (!d) return fail(res, 404, 'Department not found.'); res.json({ deleted: true }); } catch (error) { next(error); }
});

router.get('/facilities/:facilityId/doctors', authenticate, allow('facility_admin', 'solo_doctor', 'receptionist', 'admin'), facilityAccess, async (req, res, next) => {
  try { const links = await DoctorFacility.find({ facilityId: req.params.facilityId }).populate({ path: 'doctorId', populate: { path: 'userId', select: 'name email' } }).populate('departmentId'); res.json({ doctors: links.filter(l => l.doctorId).map(l => ({ id: l.id, doctorId: l.doctorId.id, name: l.doctorId.userId?.name, specialty: l.doctorId.specialty, licenseNo: l.doctorId.licenseNumber, verified: l.doctorId.verified, degrees: l.doctorId.degrees?.join(', '), experience: l.doctorId.experienceYears, status: l.status, roomNo: l.roomNo, fee: l.consultationFee, departmentId: l.departmentId?.id, department: l.departmentId?.name, note: l.note })) }); } catch (error) { next(error); }
});
router.get('/facilities/:facilityId/doctors/search', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const doctor = await Doctor.findOne({ $or: [{ licenseNumber: new RegExp(`^${escapeRegex(q)}$`, 'i') }, { _id: idOk(q) ? q : null }] }).populate('userId', 'name email');
    const user = doctor ? null : await User.findOne({ email: q.toLowerCase() });
    const byEmail = doctor || (user && await Doctor.findOne({ userId: user.id }).populate('userId', 'name email'));
    if (!byEmail) return fail(res, 404, 'No registered doctor found.');
    res.json({ doctor: { doctorId: byEmail.id, name: byEmail.userId?.name, specialty: byEmail.specialty, licenseNo: byEmail.licenseNumber, degrees: byEmail.degrees?.join(', '), experience: byEmail.experienceYears, verified: byEmail.verified } });
  } catch (error) { next(error); }
});
router.post('/facilities/:facilityId/doctors/invite', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, async (req, res, next) => {
  try { const identifier = String(req.body.identifier || ''); const doctor = await Doctor.findOne(req.body.doctorId && idOk(req.body.doctorId) ? { _id: req.body.doctorId } : { $or: [{ licenseNumber: identifier }, { userId: await User.findOne({ email: identifier.toLowerCase() }).then(u => u?._id) }] }); if (!doctor) return fail(res, 404, 'No registered doctor found.'); const existing = await DoctorFacility.findOne({ doctorId: doctor.id, facilityId: req.params.facilityId }); if (existing && ['active', 'invited', 'requested'].includes(existing.status)) return fail(res, 409, 'A link or invitation already exists.'); const link = await DoctorFacility.findOneAndUpdate({ doctorId: doctor.id, facilityId: req.params.facilityId }, { $set: { status: 'invited', roomNo: req.body.roomNo, departmentId: req.body.departmentId || null } }, { upsert: true, returnDocument: "after" }); res.status(201).json({ link: { id: link.id } }); } catch (error) { next(error); }
});
router.patch('/facilities/:facilityId/doctors/:linkId/approve', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, async (req, res, next) => {
  try { const link = await DoctorFacility.findOneAndUpdate({ _id: req.params.linkId, facilityId: req.params.facilityId, status: 'requested' }, { $set: { status: 'active', roomNo: req.body.roomNo, departmentId: req.body.departmentId || null } }, { returnDocument: "after" }); if (!link) return fail(res, 404, 'Join request not found.'); res.json(link); } catch (error) { next(error); }
});
router.patch('/facilities/:facilityId/doctors/:linkId', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, async (req, res, next) => {
  try { const update = Object.fromEntries(Object.entries(req.body).filter(([key]) => ['status', 'roomNo', 'departmentId'].includes(key))); const link = await DoctorFacility.findOneAndUpdate({ _id: req.params.linkId, facilityId: req.params.facilityId }, { $set: update }, { returnDocument: "after" }); if (!link) return fail(res, 404, 'Doctor assignment not found.'); res.json(link); } catch (error) { next(error); }
});
router.delete('/facilities/:facilityId/doctors/:linkId', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, async (req, res, next) => {
  try { const link = await DoctorFacility.findOneAndUpdate({ _id: req.params.linkId, facilityId: req.params.facilityId }, { status: 'inactive' }, { returnDocument: "after" }); if (!link) return fail(res, 404, 'Doctor assignment not found.'); res.json(link); } catch (error) { next(error); }
});

router.get('/facilities/:facilityId/staff', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, async (req, res, next) => {
  try { const rows = await FacilityStaff.find({ facilityId: req.params.facilityId }).populate('userId', 'name email phone'); res.json(rows.map(x => ({ id: x.id, role: x.role, status: x.status, user: x.userId }))); } catch (error) { next(error); }
});
router.post('/facilities/:facilityId/staff', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, async (req, res, next) => {
  try { const email = String(req.body.email || '').toLowerCase(); let user = await User.findOne({ email }); if (!user) user = await User.create({ name: req.body.name || email, email, passwordHash: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12), role: 'receptionist', status: 'pending' }); const role = req.body.role === 'admin' ? 'admin' : 'receptionist'; const entry = await FacilityStaff.findOneAndUpdate({ userId: user.id, facilityId: req.params.facilityId }, { role, status: 'invited' }, { upsert: true, returnDocument: "after" }); res.status(201).json({ id: entry.id, user: { id: user.id, name: user.name, email }, role: entry.role, status: entry.status }); } catch (error) { next(error); }
});
router.patch('/facilities/:facilityId/staff/:staffId', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, async (req, res, next) => {
  try { const entry = await FacilityStaff.findOneAndUpdate({ _id: req.params.staffId, facilityId: req.params.facilityId }, { $set: { role: req.body.role, status: req.body.status } }, { returnDocument: "after" }); if (!entry) return fail(res, 404, 'Staff account not found.'); res.json(entry); } catch (error) { next(error); }
});
router.delete('/facilities/:facilityId/staff/:staffId', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, async (req, res, next) => {
  try { const count = await FacilityStaff.countDocuments({ facilityId: req.params.facilityId, role: 'admin', status: 'active' }); const entry = await FacilityStaff.findOne({ _id: req.params.staffId, facilityId: req.params.facilityId }); if (!entry) return fail(res, 404, 'Staff account not found.'); if (entry.role === 'admin' && entry.status === 'active' && count <= 1) return fail(res, 409, 'At least one facility admin must remain.'); entry.status = 'disabled'; await entry.save(); res.json({ revoked: true }); } catch (error) { next(error); }
});

router.get('/facilities/:facilityId/manage', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, async (req, res, next) => {
  try { const f = await Facility.findById(req.params.facilityId); if (!f) return fail(res, 404, 'Facility not found.'); res.json({ ...publicFacility(f), email: f.email }); } catch (error) { next(error); }
});
router.patch('/facilities/:facilityId', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, async (req, res, next) => {
  try {
    const allowed = ['name', 'type', 'address', 'locality', 'city', 'pincode', 'phone', 'email', 'website', 'description', 'emergency24x7', 'ambulancePhone', 'insurance', 'amenities', 'hours'];
    const update = Object.fromEntries(Object.entries(req.body).filter(([key]) => allowed.includes(key)));
    if (req.body.lat != null && req.body.lng != null) update.location = { type: 'Point', coordinates: [Number(req.body.lng), Number(req.body.lat)] };
    if (update.type === 'clinic') { update.emergency24x7 = false; update.ambulancePhone = ''; update.insurance = []; }
    const f = await Facility.findByIdAndUpdate(req.params.facilityId, { $set: update }, { returnDocument: "after", runValidators: true }); if (!f) return fail(res, 404, 'Facility not found.'); res.json(publicFacility(f));
  } catch (error) { next(error); }
});
router.post('/facilities/:facilityId/media', authenticate, allow('facility_admin', 'solo_doctor', 'admin'), facilityAccess, upload.array('photos', 5), async (req, res, next) => {
  try { const photos = (req.files || []).map(f => f.filename); const facility = await Facility.findByIdAndUpdate(req.params.facilityId, { $push: { photos: { $each: photos } } }, { returnDocument: "after" }); res.json({ photos: facility.photos }); } catch (error) { next(error); }
});

router.get('/doctors/me/schedule', authenticate, allow('doctor', 'solo_doctor'), async (req, res, next) => {
  try {
    const doctor = await Doctor.findOne({ userId: req.user.id });
    const link = await DoctorFacility.findOne({ doctorId: doctor?.id, facilityId: req.query.facilityId });
    if (!link) return fail(res, 404, 'Facility assignment not found.');
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const otherShifts = await DoctorFacility.find({ doctorId: link.doctorId, status: 'active', _id: { $ne: link.id } }).populate('facilityId', 'name').select('facilityId weeklySchedule');
    const leaves = await Leave.find({ doctorFacilityId: link.id, to: { $gte: new Date() } });
    res.json({ fee: link.consultationFee, slotDuration: link.weeklySchedule[0]?.slotDurationMins || 20, maxPerSlot: link.maxPatientsPerSlot, roomNo: link.roomNo,
      shifts: link.weeklySchedule.map(s => ({ day: dayNames[s.dayOfWeek], start: s.startTime, end: s.endTime })),
      otherShifts: otherShifts.flatMap(x => x.weeklySchedule.map(s => ({ day: dayNames[s.dayOfWeek], start: s.startTime, end: s.endTime, facilityName: x.facilityId?.name }))),
      leaves: leaves.map(l => ({ id: l.id, from: l.from.toISOString().slice(0, 10), to: l.to.toISOString().slice(0, 10), reason: l.reason })) });
  } catch (error) { next(error); }
});
router.put('/doctors/me/schedule', authenticate, allow('doctor', 'solo_doctor'), async (req, res, next) => {
  try {
    const doctor = await Doctor.findOne({ userId: req.user.id }); const link = await DoctorFacility.findOne({ doctorId: doctor?.id, facilityId: req.query.facilityId, status: 'active' }); if (!link) return fail(res, 404, 'Facility assignment not found.');
    const dayNumbers = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const duration = Number(req.body.slotDuration) || 20;
    const schedule = (Array.isArray(req.body.shifts) ? req.body.shifts : []).map(s => ({ dayOfWeek: dayNumbers[s.day], startTime: s.start, endTime: s.end, slotDurationMins: duration }));
    for (const shift of schedule) if (shift.dayOfWeek == null || toMinutes(shift.startTime) >= toMinutes(shift.endTime) || ![15, 20, 30].includes(duration)) return fail(res, 400, 'A schedule shift is invalid.');
    const peers = await DoctorFacility.find({ doctorId: doctor.id, status: 'active', _id: { $ne: link.id } });
    if (schedule.some(a => peers.some(p => p.weeklySchedule.some(b => a.dayOfWeek === b.dayOfWeek && overlaps(a, b))))) return fail(res, 409, 'This schedule overlaps a shift at another facility.');
    link.weeklySchedule = schedule; link.consultationFee = Math.max(0, Number(req.body.fee) || 0); link.maxPatientsPerSlot = Math.max(1, Number(req.body.maxPerSlot) || 1); await link.save(); res.json({ fee: link.consultationFee, slotDuration: duration, maxPerSlot: link.maxPatientsPerSlot, shifts: req.body.shifts });
  } catch (error) { next(error); }
});
router.post('/doctors/me/leaves', authenticate, allow('doctor', 'solo_doctor'), async (req, res, next) => {
  try {
    const doctor = await Doctor.findOne({ userId: req.user.id });
    const link = await DoctorFacility.findOne({ doctorId: doctor?.id, facilityId: req.body.facilityId, status: 'active' });
    if (!link) return fail(res, 404, 'Facility assignment not found.');
    const from = new Date(req.body.from), to = new Date(req.body.to || req.body.from);
    if (Number.isNaN(+from) || Number.isNaN(+to) || to < from) return fail(res, 400, 'Choose a valid leave date range.');
    const affected = await Appointment.countDocuments({ doctorFacilityId: link.id, appointmentDate: { $gte: from.toISOString().slice(0, 10), $lte: to.toISOString().slice(0, 10) }, status: 'confirmed' });
    if (req.body.dryRun) return res.json({ affected });
    const leave = await Leave.create({ doctorId: doctor.id, doctorFacilityId: link.id, from, to, reason: req.body.reason });
    res.status(201).json({ leave: { id: leave.id, from: leave.from.toISOString().slice(0, 10), to: leave.to.toISOString().slice(0, 10), reason: leave.reason } });
  } catch (error) { next(error); }
});
router.delete('/doctors/me/leaves/:id', authenticate, allow('doctor', 'solo_doctor'), async (req, res, next) => {
  try { const doctor = await Doctor.findOne({ userId: req.user.id }); const leave = await Leave.findOneAndDelete({ _id: req.params.id, doctorId: doctor?.id }); if (!leave) return fail(res, 404, 'Leave not found.'); res.json({ deleted: true }); } catch (error) { next(error); }
});

router.get('/appointments/slot-preview', async (req, res, next) => {
  try { const { doctorFacilityId, date } = req.query; if (!idOk(doctorFacilityId) || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return fail(res, 400, 'Choose a facility and date.'); const link = await DoctorFacility.findById(doctorFacilityId); if (!link) return fail(res, 404, 'Schedule not found.'); const weekday = new Date(`${date}T12:00:00`).getDay(); const slots = []; for (const shift of link.weeklySchedule.filter(x => x.dayOfWeek === weekday)) for (let m = toMinutes(shift.startTime); m + shift.slotDurationMins <= toMinutes(shift.endTime) && slots.length < 80; m += shift.slotDurationMins) slots.push(toTime(m)); const [booked, holds, leaves] = await Promise.all([Appointment.find({ doctorFacilityId, appointmentDate: date, status: { $in: ['confirmed', 'checked_in', 'in_consultation'] } }).select('timeSlot'), SlotHold.find({ doctorFacilityId, appointmentDate: date, expiresAt: { $gt: new Date() } }).select('timeSlot'), Leave.findOne({ doctorFacilityId, from: { $lte: new Date(`${date}T23:59:59`) }, to: { $gte: new Date(`${date}T00:00:00`) } })]); const taken = new Set([...booked, ...holds].map(x => x.timeSlot)); res.json({ slots: leaves ? [] : slots.filter(x => !taken.has(x)), date }); } catch (error) { next(error); }
});
router.post('/appointments/lock', authenticate, allow('patient'), async (req, res, next) => {
  try {
    const { doctorFacilityId, date, slot } = req.body;
    if (!idOk(doctorFacilityId) || !/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot || '')) return fail(res, 400, 'Choose a valid slot.');
    const link = await DoctorFacility.findOne({ _id: doctorFacilityId, status: 'active' }).populate('doctorId facilityId'); if (!link || !link.doctorId?.verified || !link.facilityId?.verified || link.facilityId.status !== 'active') return fail(res, 404, 'This listing is unavailable.');
    if (new Date(`${date}T${slot}:00`) <= new Date()) return fail(res, 400, 'Choose a future appointment time.');
    const weekday = new Date(`${date}T12:00:00`).getDay();
    if (!link.weeklySchedule.some(shift => shift.dayOfWeek === weekday && toMinutes(slot) >= toMinutes(shift.startTime) && toMinutes(slot) < toMinutes(shift.endTime) && (toMinutes(slot) - toMinutes(shift.startTime)) % shift.slotDurationMins === 0)) return fail(res, 409, 'That time is not in the doctor’s schedule.');
    if (await Leave.exists({ doctorFacilityId, from: { $lte: new Date(`${date}T23:59:59`) }, to: { $gte: new Date(`${date}T00:00:00`) } })) return fail(res, 409, 'The doctor is not accepting appointments on that date.');
    const key = slotKey(doctorFacilityId, date, slot);
    if (await Appointment.exists({ slotKey: key })) return fail(res, 409, 'That slot has already been booked.');
    const expiresAt = new Date(Date.now() + 270000);
    try { await SlotHold.create({ key, userId: req.user.id, doctorFacilityId, appointmentDate: date, timeSlot: slot, expiresAt }); }
    catch (error) {
      if (error.code !== 11000) throw error;
      const renewed = await SlotHold.findOneAndUpdate({ key, userId: req.user.id, expiresAt: { $gt: new Date() } }, { $set: { expiresAt } }, { returnDocument: 'after' });
      if (!renewed) {
        const reclaimed = await SlotHold.findOneAndUpdate({ key, expiresAt: { $lte: new Date() } }, { $set: { userId: req.user.id, expiresAt } }, { returnDocument: 'after' });
        if (!reclaimed) return fail(res, 409, 'That slot is currently held by another patient.');
      }
    }
    res.json({ expiresAt });
  } catch (error) { next(error); }
});
router.post('/appointments', authenticate, allow('patient'), async (req, res, next) => {
  try {
    const { doctorFacilityId, date, slot, patient, reason, paymentMethod } = req.body;
    const key = slotKey(doctorFacilityId, date, slot);
    const hold = await SlotHold.findOne({ key, userId: req.user.id, expiresAt: { $gt: new Date() } });
    if (!hold) return fail(res, 409, 'Your slot hold expired. Choose the slot again.');
    const link = await DoctorFacility.findOne({ _id: doctorFacilityId, status: 'active' }); if (!link) return fail(res, 404, 'This appointment is unavailable.');
    const counter = await nextCounter(`${doctorFacilityId}:${date}`);
    const appointment = await Appointment.create({ patientId: req.user.id, doctorFacilityId, appointmentDate: date, timeSlot: slot, slotKey: key, tokenNo: counter.value, patientSnapshot: patient, reason, paymentMethod: paymentMethod === 'online' ? 'online' : 'clinic', feeSnapshot: link.consultationFee });
    await SlotHold.deleteOne({ _id: hold.id });
    res.status(201).json({ id: appointment.id, appointmentId: appointment.id, tokenNo: appointment.tokenNo, status: appointment.status });
  } catch (error) { if (error.code === 11000) return fail(res, 409, 'That slot was just booked. Choose another time.'); next(error); }
});
router.get('/appointments/:appointmentId/confirmation', authenticate, async (req, res, next) => {
  try {
    const a = await populateAppointment(Appointment.findById(req.params.appointmentId));
    if (!a) return fail(res, 404, 'Appointment not found.');
    if (String(a.patientId) !== req.user.id) return fail(res, 403, 'This appointment belongs to another patient.');
    const link = a.doctorFacilityId;
    res.json({
      id: a.id, bookingId: a.id, tokenNo: a.tokenNo, status: a.status, date: a.appointmentDate, slot: a.timeSlot,
      patientName: a.patientSnapshot?.name, paymentStatus: a.paymentMethod === 'online' ? 'Paid online' : 'Pay at clinic',
      doctorName: link?.doctorId?.userId?.name, facilityName: link?.facilityId?.name, address: link?.facilityId?.address,
      department: link?.departmentId?.name, roomNo: link?.roomNo, fee: a.feeSnapshot,
      qrToken: crypto.createHmac('sha256', process.env.JWT_SECRET).update(a.id).digest('hex')
    });
  } catch (error) { next(error); }
});
router.get('/appointments/patient/dashboard', authenticate, allow('patient'), async (req, res, next) => {
  try {
    const appointments = await populateAppointment(Appointment.find({ patientId: req.user.id }).sort({ appointmentDate: 1, timeSlot: 1 }).limit(100));
    const reviews = await Review.find({ patientId: req.user.id }).select('appointmentId');
    const reviewed = new Set(reviews.map(x => String(x.appointmentId))), rows = appointments.map(uiAppointment);
    const today = new Date().toISOString().slice(0, 10);
    const activeAppointment = appointments.find(a => a.appointmentDate === today && ['confirmed', 'checked_in', 'in_consultation'].includes(a.status));
    let active = null;
    if (activeAppointment) {
      const row = uiAppointment(activeAppointment), link = activeAppointment.doctorFacilityId;
      const control = await Counter.findOne({ key: `opd:${link.facilityId.id}:${link.id}:${today}` });
      active = { id: row.id, doctorName: row.doctorName, facilityName: row.facilityName, roomNo: row.roomNo, yourToken: row.tokenNo, nowServing: control?.value || 0, status: control?.state === 'paused' ? 'paused' : activeAppointment.status === 'in_consultation' ? 'consultation' : 'waiting' };
    }
    const upcoming = rows.filter(a => a.date >= today && ['booked', 'checked_in', 'in_consultation'].includes(a.status));
    const rebook = rows.filter(a => a.status === 'completed' && a.doctorFacilityId).slice(-3).map(a => ({ id: a.doctorFacilityId, doctorName: a.doctorName, facilityName: a.facilityName }));
    res.json({ name: req.user.name, active, upcoming, rebook, appointments: rows, pendingReviews: appointments.filter(x => x.status === 'completed' && !reviewed.has(x.id)).length });
  } catch (error) { next(error); }
});
router.get('/appointments/patient', authenticate, allow('patient'), async (req, res, next) => {
  try { const rows = await populateAppointment(Appointment.find({ patientId: req.user.id }).sort({ appointmentDate: -1 })); res.json(rows.map(uiAppointment)); } catch (error) { next(error); }
});
router.patch('/appointments/:id/cancel', authenticate, allow('patient'), async (req, res, next) => {
  try { const a = await Appointment.findOne({ _id: req.params.id, patientId: req.user.id, status: 'confirmed' }); if (!a) return fail(res, 404, 'Appointment not found or cannot be cancelled.'); a.status = 'cancelled'; a.slotKey = undefined; await a.save(); res.json(a); } catch (error) { next(error); }
});
router.patch('/appointments/:id/reschedule', authenticate, allow('patient'), async (req, res, next) => {
  try {
    const a = await Appointment.findOne({ _id: req.params.id, patientId: req.user.id, status: 'confirmed' });
    if (!a) return fail(res, 404, 'Appointment not found or cannot be rescheduled.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.body.date || '') || new Date(`${req.body.date}T${req.body.slot}:00`) <= new Date()) return fail(res, 400, 'Choose a future appointment time.');
    const link = await DoctorFacility.findOne({ _id: a.doctorFacilityId, status: 'active' });
    const weekday = new Date(`${req.body.date}T12:00:00`).getDay();
    if (!link || !link.weeklySchedule.some(s => s.dayOfWeek === weekday && toMinutes(req.body.slot) >= toMinutes(s.startTime) && toMinutes(req.body.slot) < toMinutes(s.endTime) && (toMinutes(req.body.slot) - toMinutes(s.startTime)) % s.slotDurationMins === 0)) return fail(res, 409, 'That time is no longer available.');
    a.appointmentDate = req.body.date; a.timeSlot = req.body.slot; a.slotKey = slotKey(link.id, req.body.date, req.body.slot); await a.save();
    res.json({ id: a.id, appointmentDate: a.appointmentDate, timeSlot: a.timeSlot });
  } catch (error) { if (error.code === 11000) return fail(res, 409, 'That slot was just booked.'); next(error); }
});
router.post('/appointments/walk-in', authenticate, allow('facility_admin', 'solo_doctor', 'receptionist', 'admin'), async (req, res, next) => {
  try { const linkId = req.body.doctorFacilityId || req.body.doctorId; let link = idOk(linkId) ? await DoctorFacility.findOne({ _id: linkId, facilityId: req.body.facilityId, status: 'active' }) : null; if (!link && idOk(linkId)) link = await DoctorFacility.findOne({ doctorId: linkId, facilityId: req.body.facilityId, status: 'active' }); if (!link) return fail(res, 404, 'Doctor is not active at this facility.'); if (req.user.role !== 'admin' && !(await FacilityStaff.exists({ userId: req.user.id, facilityId: link.facilityId, status: 'active' }))) return fail(res, 403, 'No access to this facility.'); const date = req.body.date || new Date().toISOString().slice(0, 10); const counter = await nextCounter(`${link.id}:${date}`); const a = await Appointment.create({ doctorFacilityId: link.id, appointmentDate: date, timeSlot: req.body.slot || 'Walk-in', tokenNo: counter.value, patientSnapshot: { name: req.body.name || req.body.patientName, age: req.body.age, gender: req.body.gender, phone: req.body.phone }, reason: req.body.reason || req.body.symptoms, source: 'walk_in', status: 'confirmed', feeSnapshot: link.consultationFee }); res.status(201).json({ appointment: uiAppointment(await populateAppointment(Appointment.findById(a.id))) }); } catch (error) { next(error); }
});

router.get('/facilities/:facilityId/queue', authenticate, allow('facility_admin', 'solo_doctor', 'receptionist', 'admin'), facilityAccess, async (req, res, next) => {
  try { const date = req.query.date || new Date().toISOString().slice(0, 10); const links = await DoctorFacility.find({ facilityId: req.params.facilityId, status: 'active' }).select('_id'); const ids = req.query.doctorId ? links.map(x => String(x.id)).filter(id => id === req.query.doctorId) : links.map(x => x.id); const rows = await populateAppointment(Appointment.find({ doctorFacilityId: { $in: ids }, appointmentDate: date }).sort({ tokenNo: 1 })); res.json({ appointments: rows.map(uiAppointment) }); } catch (error) { next(error); }
});
router.get('/doctors/me/queue', authenticate, allow('doctor', 'solo_doctor'), async (req, res, next) => {
  try { const doctor = await Doctor.findOne({ userId: req.user.id }); const links = await DoctorFacility.find({ doctorId: doctor?.id, facilityId: req.query.facilityId, status: 'active' }); const date = req.query.date || new Date().toISOString().slice(0, 10); const rows = await populateAppointment(Appointment.find({ doctorFacilityId: { $in: links.map(x => x.id) }, appointmentDate: date }).sort({ tokenNo: 1 })); res.json({ appointments: rows.map(uiAppointment) }); } catch (error) { next(error); }
});
router.patch('/appointments/:id/status', authenticate, allow('facility_admin', 'solo_doctor', 'receptionist', 'doctor', 'admin'), async (req, res, next) => {
  try { const a = await Appointment.findById(req.params.id).populate('doctorFacilityId'); if (!a) return fail(res, 404, 'Appointment not found.'); const link = a.doctorFacilityId; if (req.user.role === 'doctor') { const d = await Doctor.findOne({ userId: req.user.id }); if (String(link.doctorId) !== d?.id) return fail(res, 403, 'This appointment is not in your queue.'); } else if (req.user.role !== 'admin' && !(await FacilityStaff.exists({ userId: req.user.id, facilityId: link.facilityId, status: 'active' }))) return fail(res, 403, 'No access to this facility.'); const allowed = ['confirmed', 'checked_in', 'in_consultation', 'completed', 'no_show']; if (!allowed.includes(req.body.status)) return fail(res, 400, 'Unknown appointment status.'); a.status = req.body.status; if (a.status === 'checked_in') a.checkedInAt = new Date(); if (a.status === 'completed') { a.completedAt = new Date(); a.slotKey = undefined; } if (a.status === 'no_show') a.slotKey = undefined; await a.save(); res.json(a); } catch (error) { next(error); }
});
router.patch('/appointments/token-control', authenticate, allow('facility_admin', 'solo_doctor', 'receptionist', 'admin'), async (req, res, next) => {
  try { const { facilityId, doctorId, date, action } = req.body; if (req.user.role !== 'admin' && !(await FacilityStaff.exists({ userId: req.user.id, facilityId, status: 'active' }))) return fail(res, 403, 'No access to this facility.'); const key = `opd:${facilityId}:${doctorId || 'all'}:${date || new Date().toISOString().slice(0, 10)}`; const value = action === 'pause' ? 'paused' : action === 'resume' ? 'open' : 'next'; await Counter.findOneAndUpdate({ key }, { $set: { state: value }, ...(action === 'next' ? { $inc: { value: 1 } } : {}) }, { upsert: true }); res.json({ status: value }); } catch (error) { next(error); }
});

router.post('/reviews', authenticate, allow('patient'), async (req, res, next) => {
  try { const appointment = await Appointment.findOne({ _id: req.body.appointmentId, patientId: req.user.id, status: 'completed' }).populate('doctorFacilityId'); if (!appointment) return fail(res, 403, 'Reviews are limited to your completed appointments.'); const review = await Review.create({ patientId: req.user.id, doctorId: appointment.doctorFacilityId.doctorId, appointmentId: appointment.id, rating: req.body.rating, comment: req.body.comment || req.body.text || '', tags: req.body.tags || [] }); await updateRating(review.doctorId); res.status(201).json({ ...review.toObject(), id: review.id, text: review.comment }); } catch (error) { if (error.code === 11000) return fail(res, 409, 'A review already exists for this appointment.'); next(error); }
});
router.get('/reviews/my-reviews', authenticate, allow('patient'), async (req, res, next) => {
  try { const reviews = await Review.find({ patientId: req.user.id }).populate('doctorId').sort({ createdAt: -1 }); res.json(reviews.map(r => ({ ...r.toObject(), id: r.id, text: r.comment }))); } catch (error) { next(error); }
});
router.patch('/reviews/:id', authenticate, allow('patient'), async (req, res, next) => {
  try { const review = await Review.findOneAndUpdate({ _id: req.params.id, patientId: req.user.id }, { $set: { rating: req.body.rating, comment: req.body.comment, tags: req.body.tags } }, { returnDocument: "after", runValidators: true }); if (!review) return fail(res, 404, 'Review not found.'); await updateRating(review.doctorId); res.json(review); } catch (error) { next(error); }
});
router.delete('/reviews/:id', authenticate, allow('patient'), async (req, res, next) => {
  try { const review = await Review.findOneAndDelete({ _id: req.params.id, patientId: req.user.id }); if (!review) return fail(res, 404, 'Review not found.'); await updateRating(review.doctorId); res.json({ deleted: true }); } catch (error) { next(error); }
});
router.post('/reviews/:id/reply', authenticate, allow('doctor', 'solo_doctor'), async (req, res, next) => {
  try { const doctor = await Doctor.findOne({ userId: req.user.id }); const review = await Review.findOne({ _id: req.params.id, doctorId: doctor?.id, status: 'visible' }); if (!review) return fail(res, 404, 'Review not found.'); if (review.doctorReply) return fail(res, 409, 'A reply has already been posted.'); review.doctorReply = String(req.body.reply || '').slice(0, 1000); await review.save(); res.json(review); } catch (error) { next(error); }
});
router.post('/reviews/:id/flag', authenticate, async (req, res, next) => {
  try { const review = await Review.findByIdAndUpdate(req.params.id, { $set: { status: 'flagged', reportReason: req.body.reason || req.body.note || 'Reported by user' } }, { returnDocument: "after" }); if (!review) return fail(res, 404, 'Review not found.'); res.json(review); } catch (error) { next(error); }
});

router.get('/facilities/:facilityId/dashboard', authenticate, allow('facility_admin', 'solo_doctor', 'receptionist', 'admin'), facilityAccess, async (req, res, next) => {
  try { const date = new Date().toISOString().slice(0, 10); const links = await DoctorFacility.find({ facilityId: req.params.facilityId, status: 'active' }); const ids = links.map(x => x.id); const [appointments, pendingRequests] = await Promise.all([Appointment.countDocuments({ doctorFacilityId: { $in: ids }, appointmentDate: date }), DoctorFacility.countDocuments({ facilityId: req.params.facilityId, status: 'requested' })]); res.json({ todayBookings: appointments, activeDoctorsToday: links.length, pendingJoinRequests: pendingRequests, upcoming: await populateAppointment(Appointment.find({ doctorFacilityId: { $in: ids }, appointmentDate: date, status: 'confirmed' }).sort({ tokenNo: 1 }).limit(5)) }); } catch (error) { next(error); }
});
router.get('/doctors/me/dashboard', authenticate, allow('doctor', 'solo_doctor'), async (req, res, next) => {
  try { const doctor = await Doctor.findOne({ userId: req.user.id }); const links = await DoctorFacility.find({ doctorId: doctor?.id, ...(req.query.facilityId ? { facilityId: req.query.facilityId } : {}), status: 'active' }); const ids = links.map(x => x.id); const today = new Date().toISOString().slice(0, 10); const [todayPatients, pendingAppointments] = await Promise.all([Appointment.countDocuments({ doctorFacilityId: { $in: ids }, appointmentDate: today }), Appointment.countDocuments({ doctorFacilityId: { $in: ids }, status: 'confirmed', appointmentDate: { $gte: today } })]); res.json({ todayPatients, pendingAppointments, nextToken: 1, averageRating: doctor?.ratingAverage || 0, upcoming: await populateAppointment(Appointment.find({ doctorFacilityId: { $in: ids }, appointmentDate: today, status: 'confirmed' }).sort({ tokenNo: 1 }).limit(5)) }); } catch (error) { next(error); }
});
router.get('/doctors/me/stats', authenticate, allow('doctor', 'solo_doctor'), async (req, res, next) => {
  try { const doctor = await Doctor.findOne({ userId: req.user.id }); const [completed, cancelled, reviews] = await Promise.all([Appointment.countDocuments({ status: 'completed' }), Appointment.countDocuments({ status: 'cancelled' }), Review.find({ doctorId: doctor?.id, status: 'visible' }).sort({ createdAt: -1 }).limit(50)]); res.json({ totalConsultations: completed, completed, cancelled, completionRate: completed + cancelled ? Math.round(100 * completed / (completed + cancelled)) : 0, averageRating: doctor?.ratingAverage || 0, ratingCount: doctor?.ratingCount || 0, reviews }); } catch (error) { next(error); }
});

router.get('/admin/dashboard', authenticate, allow('admin'), async (req, res, next) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const [patients, doctors, facilities, appointments, pendingDoctors, pendingFacilities, totalReviews, flaggedReviews, recentDocs, recentFacs, recentAppts, allDoctors] = await Promise.all([
      User.countDocuments({ role: 'patient' }),
      Doctor.countDocuments({ verified: true }),
      Facility.countDocuments({ verified: true }),
      Appointment.countDocuments({ appointmentDate: today }),
      Doctor.countDocuments({ status: 'pending' }),
      Facility.countDocuments({ status: 'pending' }),
      Review.countDocuments({}),
      Review.countDocuments({ status: 'flagged' }),
      Doctor.find().populate('userId', 'name').sort({ createdAt: -1 }).limit(3),
      Facility.find().sort({ createdAt: -1 }).limit(3),
      Appointment.find().sort({ createdAt: -1 }).limit(3),
      Doctor.find().select('specialty')
    ]);
    const specCounts = {};
    for (const d of allDoctors) {
      const k = d.specialty || 'General Medicine';
      specCounts[k] = (specCounts[k] || 0) + 1;
    }
    const specTotal = Math.max(1, allDoctors.length);
    const topSpecialties = Object.entries(specCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => ({ name, count, percent: Math.round((count / specTotal) * 100) }));
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const dailyBookings = [];
    for (let i = 6; i >= 0; i -= 1) {
      const dt = new Date(Date.now() - i * 86400000);
      const iso = dt.toISOString().slice(0, 10);
      const cnt = await Appointment.countDocuments({ appointmentDate: iso });
      dailyBookings.push({ day: dayNames[dt.getDay()], date: iso, count: cnt });
    }
    const recentActivity = [
      ...recentDocs.map(d => ({ type: 'doctor', title: `Doctor ${d.verified ? 'verified' : 'registered'}: ${d.userId?.name || 'Doctor'}`, detail: d.specialty || 'General Medicine', time: d.createdAt })),
      ...recentFacs.map(f => ({ type: 'facility', title: `Facility ${f.verified ? 'approved' : 'submitted'}: ${f.name}`, detail: `${f.type} • ${f.city}`, time: f.createdAt })),
      ...recentAppts.map(a => ({ type: 'appointment', title: `Appointment #${a.tokenNo} (${a.status})`, detail: a.appointmentDate, time: a.createdAt }))
    ].sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0)).slice(0, 8);
    res.json({
      totalPatients: patients, verifiedDoctors: doctors, verifiedFacilities: facilities,
      todayAppointments: appointments, pendingVerifications: pendingDoctors + pendingFacilities,
      totalReviews, flaggedReviews, dailyBookings, topSpecialties, recentActivity
    });
  } catch (error) { next(error); }
});
router.get('/admin/verifications', authenticate, allow('admin'), async (req, res, next) => {
  try {
    const rawStatus = String(req.query.status || 'pending').toLowerCase();
    const statusMap = { pending: 'pending', reupload: 'pending', rejected: 'suspended', suspended: 'suspended', approved: 'active', active: 'active' };
    const filter = rawStatus === 'all' ? {} : { status: statusMap[rawStatus] || 'pending' };
    const [doctors, facilities, pendingDoctors, pendingFacilities, rejectedCount] = await Promise.all([
      Doctor.find(filter).populate('userId', 'name email phone').sort({ createdAt: -1 }),
      Facility.find(filter).sort({ createdAt: -1 }),
      Doctor.countDocuments({ status: 'pending' }),
      Facility.countDocuments({ status: 'pending' }),
      Promise.all([Doctor.countDocuments({ status: 'suspended' }), Facility.countDocuments({ status: 'suspended' })]).then(([a, b]) => a + b)
    ]);
    res.json({
      doctors: doctors.map(d => ({ ...publicDoctor(d), status: d.status, issuingCouncil: d.issuingCouncil, licenseDocument: d.licenseDocument, city: d.city || '' })),
      facilities: facilities.map(f => ({ ...publicFacility(f), verificationDocuments: f.verificationDocuments })),
      counts: { pendingDoctors, pendingFacilities, reupload: 0, rejected: rejectedCount }
    });
  } catch (error) { next(error); }
});
router.patch('/admin/verifications/:kind/:id/:action', authenticate, allow('admin'), async (req, res, next) => {
  try {
    const model = req.params.kind === 'doctor' ? Doctor : req.params.kind === 'facility' ? Facility : null;
    if (!model) return fail(res, 400, 'Unknown verification type.');
    if (!idOk(req.params.id)) return fail(res, 400, 'Invalid record ID.');
    const action = String(req.params.action || '').toLowerCase();
    const accepted = action === 'approve';
    const nextStatus = accepted ? 'active' : action === 'reject' ? 'suspended' : 'pending';
    const item = await model.findByIdAndUpdate(req.params.id, { $set: { status: nextStatus, verified: accepted } }, { returnDocument: 'after' });
    if (!item) return fail(res, 404, 'Verification item not found.');
    res.json({ ok: true, action, item });
  } catch (error) { next(error); }
});
router.get('/admin/catalog/:kind', authenticate, allow('admin'), async (req, res, next) => {
  try {
    const model = { specialties: Specialty, symptoms: Symptom, cities: City }[req.params.kind];
    if (!model) return fail(res, 404, 'Catalog not found.');
    const rows = await model.find().sort('name').lean();
    if (req.params.kind === 'specialties') {
      const counts = await Doctor.aggregate([{ $group: { _id: '$specialty', count: { $sum: 1 } } }]);
      const map = Object.fromEntries(counts.map(c => [String(c._id || '').toLowerCase(), c.count]));
      return res.json(rows.map(r => ({ ...r, id: String(r._id), doctorCount: map[String(r.name || '').toLowerCase()] || 0 })));
    }
    res.json(rows.map(r => ({ ...r, id: String(r._id) })));
  } catch (error) { next(error); }
});
router.post('/admin/catalog/:kind', authenticate, allow('admin'), async (req, res, next) => {
  try {
    const model = { specialties: Specialty, symptoms: Symptom, cities: City }[req.params.kind];
    if (!model) return fail(res, 404, 'Catalog not found.');
    const payload = { ...req.body };
    if (req.params.kind === 'specialties' && !payload.slug && payload.name) {
      payload.slug = String(payload.name).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    }
    if (req.params.kind === 'symptoms' && !payload.specialtyId) {
      const spec = await Specialty.findOne({ active: true }).select('_id');
      if (spec) payload.specialtyId = spec._id;
    }
    const item = await model.create(payload);
    res.status(201).json({ ...item.toObject(), id: item.id });
  } catch (error) { next(error); }
});
router.patch('/admin/catalog/:kind/:id', authenticate, allow('admin'), async (req, res, next) => {
  try {
    const model = { specialties: Specialty, symptoms: Symptom, cities: City }[req.params.kind];
    if (!model) return fail(res, 404, 'Catalog not found.');
    if (!idOk(req.params.id)) return fail(res, 400, 'Invalid catalog item ID.');
    const item = await model.findByIdAndUpdate(req.params.id, { $set: req.body }, { returnDocument: 'after', runValidators: true });
    if (!item) return fail(res, 404, 'Catalog item not found.');
    res.json({ ...item.toObject(), id: item.id });
  } catch (error) { next(error); }
});
router.delete('/admin/catalog/:kind/:id', authenticate, allow('admin'), async (req, res, next) => {
  try {
    const model = { specialties: Specialty, symptoms: Symptom, cities: City }[req.params.kind];
    if (!model) return fail(res, 404, 'Catalog not found.');
    if (!idOk(req.params.id)) return fail(res, 400, 'Invalid catalog item ID.');
    const item = await model.findByIdAndDelete(req.params.id);
    if (!item) return fail(res, 404, 'Catalog item not found.');
    res.json({ ok: true, deleted: true, id: req.params.id });
  } catch (error) { next(error); }
});
router.get('/admin/listings', authenticate, allow('admin'), async (req, res, next) => {
  try {
    const [doctors, facilities, users, links] = await Promise.all([
      Doctor.find().populate('userId', 'name email phone status'),
      Facility.find(),
      User.find({ role: 'patient' }).select('name email phone status city createdAt'),
      DoctorFacility.find({ status: 'active' }).select('doctorId facilityId')
    ]);
    const facCounts = {};
    for (const l of links) facCounts[String(l.doctorId)] = (facCounts[String(l.doctorId)] || 0) + 1;
    const byAddr = {};
    for (const f of facilities) {
      const key = String(f.address || '').toLowerCase().trim();
      if (!key) continue;
      (byAddr[key] = byAddr[key] || []).push(publicFacility(f));
    }
    const duplicates = Object.values(byAddr).filter(g => g.length > 1).map((g, i) => ({
      id: `dup-${i + 1}`,
      reason: `Shared address match (${g.length} listings)`,
      address: g[0].address,
      items: g.map(x => `${x.name} (${x.type})`),
      status: 'open'
    }));
    res.json({
      doctors: doctors.map(d => ({ ...publicDoctor(d), status: d.status, facilityCount: facCounts[String(d._id)] || 0 })),
      facilities: facilities.map(publicFacility),
      users: users.map(u => ({ ...u.toObject(), id: u.id })),
      duplicates
    });
  } catch (error) { next(error); }
});
router.patch('/admin/listings/:kind/:id/status', authenticate, allow('admin'), async (req, res, next) => {
  try {
    const model = { doctor: Doctor, facility: Facility, user: User }[req.params.kind];
    if (!model) return fail(res, 400, 'Unknown listing type.');
    if (!idOk(req.params.id)) return fail(res, 400, 'Invalid record ID.');
    const status = String(req.body.status || '');
    if (!['active', 'suspended', 'pending'].includes(status)) return fail(res, 400, 'Invalid status.');
    const item = await model.findByIdAndUpdate(req.params.id, { $set: { status } }, { returnDocument: 'after' });
    if (!item) return fail(res, 404, 'Record not found.');
    res.json({ ok: true, id: item.id, status: item.status });
  } catch (error) { next(error); }
});
router.patch('/admin/facilities/:id/feature', authenticate, allow('admin'), async (req, res, next) => {
  try { const facility = await Facility.findByIdAndUpdate(req.params.id, { featured: !!req.body.featured }, { returnDocument: "after" }); if (!facility) return fail(res, 404, 'Facility not found.'); res.json(publicFacility(facility)); } catch (error) { next(error); }
});
router.get('/admin/reviews', authenticate, allow('admin'), async (req, res, next) => {
  try {
    const status = req.query.status && req.query.status !== 'all' ? { status: req.query.status } : {};
    const reviews = await Review.find(status).populate('patientId', 'name email').populate({ path: 'doctorId', populate: { path: 'userId', select: 'name' } }).sort({ createdAt: -1 });
    res.json(reviews.map(r => ({
      id: r.id,
      appointmentId: String(r.appointmentId || ''),
      doctorName: r.doctorId?.userId?.name || 'Doctor',
      patientName: r.patientId?.name || 'Verified Patient',
      rating: r.rating,
      comment: r.comment,
      doctorReply: r.doctorReply || '',
      tags: r.tags || [],
      status: r.status,
      reportReason: r.reportReason || '',
      createdAt: r.createdAt
    })));
  } catch (error) { next(error); }
});
router.patch('/admin/reviews/:id/moderate', authenticate, allow('admin'), async (req, res, next) => {
  try {
    if (!idOk(req.params.id)) return fail(res, 400, 'Invalid review ID.');
    const action = String(req.body.action || '').toLowerCase();
    if (action === 'delete') {
      const deleted = await Review.findByIdAndDelete(req.params.id);
      if (!deleted) return fail(res, 404, 'Review not found.');
      await updateRating(deleted.doctorId);
      return res.json({ ok: true, deleted: true, id: req.params.id });
    }
    if (action === 'warn') {
      const existing = await Review.findById(req.params.id);
      if (!existing) return fail(res, 404, 'Review not found.');
      return res.json({ ok: true, warned: true, id: existing.id, message: 'Warning recorded for this user.' });
    }
    const status = action === 'hide' ? 'hidden' : 'visible';
    const update = { status };
    if (status === 'visible') update.reportReason = '';
    const review = await Review.findByIdAndUpdate(req.params.id, { $set: update }, { returnDocument: 'after' });
    if (!review) return fail(res, 404, 'Review not found.');
    await updateRating(review.doctorId);
    res.json({ ok: true, review });
  } catch (error) { next(error); }
});
router.get('/admin/documents/:filename', authenticate, allow('admin'), (req, res) => {
  const filename = path.basename(req.params.filename);
  const file = path.join(uploads, filename);
  if (!fs.existsSync(file)) return fail(res, 404, 'Document not found.');
  res.sendFile(file);
});

async function updateRating(doctorId) {
  const [result] = await Review.aggregate([{ $match: { doctorId: new mongoose.Types.ObjectId(doctorId), status: 'visible' } }, { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } }]);
  await Doctor.updateOne({ _id: doctorId }, { $set: { ratingAverage: result?.average || 0, ratingCount: result?.count || 0 } });
}
function toMinutes(value) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value || '')) return 0; const [h, m] = value.split(':').map(Number); return h * 60 + m; }
function toTime(value) { return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`; }
function overlaps(a, b) { return toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime); }
function escapeRegex(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
async function nextCounter(key) {
  try { return await Counter.findOneAndUpdate({ key }, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after' }); }
  catch (error) {
    if (error.code !== 11000) throw error;
    return Counter.findOneAndUpdate({ key }, { $inc: { value: 1 } }, { returnDocument: 'after' });
  }
}

module.exports = router;