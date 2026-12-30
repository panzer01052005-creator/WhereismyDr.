const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const mongoose = require('mongoose');
const {
  User,
  Facility,
  Department,
  Doctor,
  DoctorFacility,
  Appointment,
  Review,
  Specialty,
  Symptom,
  City,
  Counter
} = require('./models');
const { getJwtSecret } = require('./auth');
const { isValidIndianPincode, lookupIndianPincode } = require('../lib/pincode-lookup');
const {
  DoctorLiveMeta,
  FacilityLiveMeta,
  Pharmacy,
  HealthRecord,
  SavedItem,
  ReviewVibeMeta,
  PartnerApplication,
  ClinicHoliday,
  BookingExtension
} = require('./wmd-models');

const router = express.Router();

const os = require('os');
const uploadDir = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : (process.env.VERCEL ? path.join(os.tmpdir(), 'wmd-uploads') : path.resolve(process.cwd(), 'uploads'));
try { fs.mkdirSync(uploadDir, { recursive: true }); } catch {}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').slice(0, 10) || '.dat';
    cb(null, `wmd-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
  }
});
const allowedUploadMimes = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const allowedUploadExts = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);
const upload = multer({
  storage,
  limits: { fileSize: 4 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (allowedUploadMimes.has(file.mimetype) && allowedUploadExts.has(ext)) return cb(null, true);
    cb(new Error('File type not allowed'));
  }
});

const SPECIALTY_CATEGORY_MAP = {
  'general-medicine': 'Everyday Care',
  pediatrics: 'Everyday Care',
  ent: 'Everyday Care',
  dermatology: 'Mind & Lifestyle',
  'mental-health': 'Mind & Lifestyle',
  dental: 'Dental & Vision',
  ophthalmology: 'Dental & Vision',
  gynecology: 'Specialists',
  orthopedics: 'Specialists',
  cardiology: 'Specialists'
};

const SPECIALTY_ICON_MAP = {
  'general-medicine': '🩺',
  pediatrics: '🧸',
  ent: '👂',
  dermatology: '✨',
  'mental-health': '🧠',
  dental: '🦷',
  ophthalmology: '👁️',
  gynecology: '💜',
  orthopedics: '🦴',
  cardiology: '🫀'
};

function todayISO(offset = 0) {
  return new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
}

function getGuestKey(req, res) {
  let gk = req.cookies?.wmd_guest || req.headers['x-guest-key'];
  if (!gk && res) {
    gk = 'g_' + crypto.randomBytes(8).toString('hex');
    res.cookie('wmd_guest', gk, { maxAge: 30 * 86400000, httpOnly: false, sameSite: 'lax' });
  }
  return gk || 'default_guest';
}

async function resolveCurrentUser(req) {
  const secret = getJwtSecret();
  const token = req.cookies?.wimd_session || req.cookies?.wmd_auth;
  if (!token || !secret) return null;
  try {
    const decoded = jwt.verify(token, secret);
    const id = decoded.userId || decoded.id || decoded.sub || decoded._id;
    if (!id || !mongoose.isValidObjectId(id)) return null;
    const user = await User.findById(id).select('-passwordHash').lean();
    return user || null;
  } catch {
    return null;
  }
}

async function allocateNextToken(doctorFacilityId, appointmentDate, minStart = 11) {
  const counterKey = `token:${doctorFacilityId}:${appointmentDate}`;
  const latestAppt = await Appointment.findOne({ doctorFacilityId, appointmentDate }).sort({ tokenNo: -1 }).lean();
  const floorVal = Math.max(minStart, (latestAppt?.tokenNo || minStart - 1) + 1);
  const existingCounter = await Counter.findOne({ key: counterKey }).lean();
  if (!existingCounter || (existingCounter.value || 0) < floorVal - 1) {
    await Counter.updateOne(
      { key: counterKey },
      { $max: { value: floorVal - 1 }, $setOnInsert: { key: counterKey } },
      { upsert: true }
    );
  }
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const updated = await Counter.findOneAndUpdate(
      { key: counterKey },
      { $inc: { value: 1 } },
      { returnDocument: 'after', upsert: true }
    );
    const candidate = Math.max(updated?.value || floorVal, floorVal + attempt);
    const collision = await Appointment.exists({ doctorFacilityId, appointmentDate, tokenNo: candidate });
    if (!collision) return candidate;
  }
  return floorVal + 50;
}

function parseUserCoords(query = {}) {
  const lat = Number(query.lat);
  const lng = Number(query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (v) => (v * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

function estimateEtaMins(distanceKm) {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return 3;
  return Math.max(3, Math.round(distanceKm * 3.5));
}

function resolveEntityCoords(fac, meta) {
  const coords = fac?.location?.coordinates;
  if (
    Array.isArray(coords) &&
    coords.length === 2 &&
    Number.isFinite(Number(coords[0])) &&
    Number.isFinite(Number(coords[1])) &&
    !(Number(coords[0]) === 0 && Number(coords[1]) === 0)
  ) {
    return {
      x: meta?.mapCoords?.x ?? 50,
      y: meta?.mapCoords?.y ?? 50,
      lat: Number(coords[1]),
      lng: Number(coords[0])
    };
  }
  const mLat = Number(meta?.mapCoords?.lat);
  const mLng = Number(meta?.mapCoords?.lng);
  if (Number.isFinite(mLat) && Number.isFinite(mLng) && !(mLat === 0 && mLng === 0)) {
    return {
      x: meta?.mapCoords?.x ?? 50,
      y: meta?.mapCoords?.y ?? 50,
      lat: mLat,
      lng: mLng
    };
  }
  return { x: meta?.mapCoords?.x ?? 50, y: meta?.mapCoords?.y ?? 50, lat: 28.9845, lng: 77.7064 };
}

const geocodeCache = global.__wmdGeocodeCache || new Map();
global.__wmdGeocodeCache = geocodeCache;
const distanceCache = global.__wmdDistanceCache || new Map();
global.__wmdDistanceCache = distanceCache;

function getGeoapifyKey() {
  return String(process.env.GEOAPIFY_API_KEY || '').trim();
}

function getGoogleMapsKey() {
  return String(process.env.GOOGLE_MAPS_API_KEY || '').trim();
}

async function applyGeoapifyRouteMatrix(userCoords, items, key) {
  const uniqueKeys = [];
  const keyToCoords = new Map();
  for (const item of items) {
    const lat = Number(item.mapCoords?.lat);
    const lng = Number(item.mapCoords?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const destKey = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    if (!keyToCoords.has(destKey)) {
      keyToCoords.set(destKey, [lng, lat]); // Geoapify uses [lon, lat]
      uniqueKeys.push(destKey);
    }
  }
  if (!uniqueKeys.length) return items;

  const originKey = `g:${userCoords.lat.toFixed(3)},${userCoords.lng.toFixed(3)}`;
  const results = new Map();
  const missing = [];
  const now = Date.now();
  for (const dk of uniqueKeys) {
    const cached = distanceCache.get(`${originKey}->${dk}`);
    if (cached && cached.exp > now) results.set(dk, cached.val);
    else missing.push(dk);
  }

  for (let i = 0; i < missing.length; i += 25) {
    const batch = missing.slice(i, i + 25);
    try {
      const r = await fetch(`https://api.geoapify.com/v1/routematrix?apiKey=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'drive',
          sources: [{ location: [userCoords.lng, userCoords.lat] }],
          targets: batch.map((dk) => ({ location: keyToCoords.get(dk) }))
        }),
        signal: AbortSignal.timeout(6000)
      });
      if (!r.ok) continue;
      const data = await r.json();
      const row = data.sources_to_targets?.[0] || [];
      row.forEach((cell, idx) => {
        if (!cell) return;
        const meters = Number(cell.distance);
        const seconds = Number(cell.time);
        if (!Number.isFinite(meters) || !Number.isFinite(seconds)) return;
        const val = {
          distanceKm: Math.round((meters / 1000) * 10) / 10,
          etaMins: Math.max(1, Math.round(seconds / 60)),
          distanceSource: 'geoapify'
        };
        const dk = batch[idx];
        results.set(dk, val);
        if (distanceCache.size > 1000) distanceCache.clear();
        distanceCache.set(`${originKey}->${dk}`, { val, exp: now + 5 * 60 * 1000 });
      });
    } catch {
      // Gracefully fall back to Haversine
    }
  }

  return items.map((item) => {
    const lat = Number(item.mapCoords?.lat);
    const lng = Number(item.mapCoords?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return item;
    const hit = results.get(`${lat.toFixed(5)},${lng.toFixed(5)}`);
    return hit ? { ...item, ...hit } : item;
  });
}

async function applyGoogleDistanceMatrix(userCoords, items) {
  const geoKey = getGeoapifyKey();
  if (geoKey && userCoords && Array.isArray(items) && items.length) {
    return applyGeoapifyRouteMatrix(userCoords, items, geoKey);
  }
  const key = getGoogleMapsKey();
  if (!key || !userCoords || !Array.isArray(items) || !items.length) return items;

  const uniqueKeys = [];
  const keyToIdx = new Map();
  for (const item of items) {
    const lat = Number(item.mapCoords?.lat);
    const lng = Number(item.mapCoords?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const destKey = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    if (!keyToIdx.has(destKey)) {
      keyToIdx.set(destKey, uniqueKeys.length);
      uniqueKeys.push(destKey);
    }
  }
  if (!uniqueKeys.length) return items;

  const originKey = `${userCoords.lat.toFixed(3)},${userCoords.lng.toFixed(3)}`;
  const results = new Map();
  const missing = [];
  const now = Date.now();
  for (const dk of uniqueKeys) {
    const ck = `${originKey}->${dk}`;
    const cached = distanceCache.get(ck);
    if (cached && cached.exp > now) results.set(dk, cached.val);
    else missing.push(dk);
  }

  for (let i = 0; i < missing.length; i += 25) {
    const batch = missing.slice(i, i + 25);
    try {
      const url =
        `https://maps.googleapis.com/maps/api/distancematrix/json` +
        `?origins=${encodeURIComponent(`${userCoords.lat},${userCoords.lng}`)}` +
        `&destinations=${encodeURIComponent(batch.join('|'))}` +
        `&mode=driving&departure_time=now&units=metric` +
        `&key=${encodeURIComponent(key)}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!r.ok) continue;
      const data = await r.json();
      if (data.status !== 'OK') continue;
      const elements = data.rows?.[0]?.elements || [];
      elements.forEach((el, idx) => {
        if (!el || el.status !== 'OK') return;
        const meters = Number(el.distance?.value);
        const seconds = Number(el.duration_in_traffic?.value ?? el.duration?.value);
        if (!Number.isFinite(meters) || !Number.isFinite(seconds)) return;
        const val = {
          distanceKm: Math.round((meters / 1000) * 10) / 10,
          etaMins: Math.max(1, Math.round(seconds / 60)),
          distanceSource: el.duration_in_traffic ? 'google-traffic' : 'google'
        };
        const dk = batch[idx];
        results.set(dk, val);
        if (distanceCache.size > 1000) distanceCache.clear();
        distanceCache.set(`${originKey}->${dk}`, { val, exp: now + 5 * 60 * 1000 });
      });
    } catch {
      // Gracefully keep Haversine distances if Google API times out or quota fails
    }
  }

  return items.map((item) => {
    const lat = Number(item.mapCoords?.lat);
    const lng = Number(item.mapCoords?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return item;
    const hit = results.get(`${lat.toFixed(5)},${lng.toFixed(5)}`);
    return hit ? { ...item, ...hit } : item;
  });
}

async function enrichDoctors(filter = {}) {
  const userCoords = parseUserCoords(filter);
  const doctors = await Doctor.find({ status: 'active' }).populate('userId', 'name email phone').lean();
  const metas = await DoctorLiveMeta.find({}).lean();
  const dfs = await DoctorFacility.find({ status: 'active' }).populate('facilityId').lean();

  const metaByDoc = new Map(metas.map((m) => [String(m.doctorId), m]));
  const dfsByDoc = new Map();
  for (const df of dfs) {
    const key = String(df.doctorId);
    if (!dfsByDoc.has(key)) dfsByDoc.set(key, []);
    dfsByDoc.get(key).push(df);
  }

  let list = doctors.map((doc) => {
    const meta = metaByDoc.get(String(doc._id)) || {};
    const docDfs = dfsByDoc.get(String(doc._id)) || [];
    const preferredDf = meta.doctorFacilityId
      ? docDfs.find((x) => String(x._id) === String(meta.doctorFacilityId))
      : null;
    const df = preferredDf || docDfs[0] || {};
    const fac = df.facilityId && typeof df.facilityId === 'object' ? df.facilityId : null;
    const allFacilities = docDfs
      .filter((x) => x.facilityId && typeof x.facilityId === 'object')
      .map((x) => ({
        doctorFacilityId: String(x._id),
        facilityId: String(x.facilityId._id),
        name: x.facilityId.name,
        type: x.facilityId.type,
        locality: x.facilityId.locality,
        address: x.facilityId.address,
        consultationFee: x.consultationFee,
        roomNo: x.roomNo || 'Room 101'
      }));

    return {
      id: String(doc._id),
      slug: meta.slug || String(doc._id),
      doctorFacilityId: df._id ? String(df._id) : null,
      name: doc.userId?.name || 'Verified Doctor',
      email: doc.userId?.email || '',
      phone: doc.userId?.phone || '',
      specialty: doc.specialty,
      specialtySlug: meta.specialtySlug || doc.specialty.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      degrees: doc.degrees || ['MBBS'],
      experienceYears: doc.experienceYears || 5,
      bio: doc.bio || '',
      languages: doc.languages || ['English', 'Hindi'],
      gender: doc.gender || 'any',
      photo: doc.photo || '/assets/images/dr-aanya-mehta.jpg',
      licenseNumber: doc.licenseNumber || 'Verified MCI',
      issuingCouncil: doc.issuingCouncil || 'Medical Council',
      verified: doc.verified !== false,
      ratingAverage: Number(doc.ratingAverage || 4.8).toFixed(1),
      ratingCount: doc.ratingCount || 48,
      consultationFee: df.consultationFee || 500,
      roomNo: df.roomNo || 'Room 101',
      weeklySchedule: df.weeklySchedule || [],
      allFacilities,
      facility: fac
        ? {
            id: String(fac._id),
            name: fac.name,
            type: fac.type,
            address: fac.address,
            locality: fac.locality,
            city: fac.city,
            phone: fac.phone,
            emergency24x7: Boolean(fac.emergency24x7),
            ambulancePhone: fac.ambulancePhone || fac.phone,
            photos: fac.photos || ['/assets/images/clinic-lobby.jpg']
          }
        : null,
      tagline: meta.tagline || doc.bio || '',
      vibeTags: meta.vibeTags || [
        { label: 'Explains Clearly', emoji: '✨', count: 42, percent: 92 },
        { label: 'On-Time', emoji: '⏱️', count: 38, percent: 89 }
      ],
      telehealthAvailable: meta.telehealthAvailable !== false,
      telehealthFee: meta.telehealthFee || 299,
      followUpIncluded: meta.followUpIncluded !== false,
      nextVideoMins: meta.nextVideoMins || 8,
      avgWaitMins: meta.avgWaitMins || 14,
      currentWaitMins: meta.currentWaitMins ?? 12,
      servingToken: meta.servingToken || 11,
      queueCount: meta.queueCount ?? 2,
      statusMode: meta.statusMode || 'open',
      breakNote: meta.breakNote || '',
      emergencyReady: Boolean(meta.emergencyReady),
      ...(() => {
        const resolvedCoords = resolveEntityCoords(fac, meta);
        if (userCoords) {
          const dist = haversineKm(userCoords.lat, userCoords.lng, resolvedCoords.lat, resolvedCoords.lng);
          return {
            distanceKm: dist,
            etaMins: estimateEtaMins(dist),
            distanceSource: 'gps',
            mapCoords: resolvedCoords
          };
        }
        return {
          distanceKm: meta.distanceKm ?? 1.5,
          etaMins: meta.etaMins ?? 6,
          distanceSource: 'default',
          mapCoords: resolvedCoords
        };
      })(),
      featured: Boolean(meta.featured)
    };
  });

  if (userCoords) {
    list = await applyGoogleDistanceMatrix(userCoords, list);
  }

  if (filter.ids) {
    const set = new Set(String(filter.ids).split(',').map((s) => s.trim()).filter(Boolean));
    list = list.filter((d) => set.has(d.id) || set.has(d.slug));
  }
  if (filter.q) {
    const q = String(filter.q).toLowerCase().trim();
    list = list.filter((d) =>
      [d.name, d.specialty, d.bio, d.tagline, d.facility?.name, d.facility?.locality, ...(d.vibeTags || []).map((v) => v.label)]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }
  if (filter.specialty && filter.specialty !== 'all') {
    const sp = String(filter.specialty).toLowerCase();
    list = list.filter((d) => d.specialtySlug === sp || d.specialty.toLowerCase().includes(sp));
  }
  if (filter.gender && filter.gender !== 'any') {
    list = list.filter((d) => d.gender.toLowerCase() === String(filter.gender).toLowerCase());
  }
  if (filter.language && filter.language !== 'any') {
    const lang = String(filter.language).toLowerCase();
    list = list.filter((d) => (d.languages || []).some((l) => l.toLowerCase() === lang));
  }
  if (filter.maxFee) {
    const max = Number(filter.maxFee);
    if (!Number.isNaN(max) && max > 0) {
      list = list.filter((d) => d.consultationFee <= max || (filter.telehealth === 'true' && d.telehealthFee <= max));
    }
  }
  if (filter.radiusKm) {
    const rad = Number(filter.radiusKm);
    if (!Number.isNaN(rad) && rad > 0) list = list.filter((d) => d.distanceKm <= rad);
  }
  if (filter.openNow === 'true') {
    list = list.filter((d) => d.statusMode === 'open');
  }
  if (filter.telehealth === 'true') {
    list = list.filter((d) => d.telehealthAvailable);
  }
  if (filter.under300 === 'true') {
    list = list.filter((d) => d.telehealthFee <= 300);
  }
  if (filter.followUpIncluded === 'true') {
    list = list.filter((d) => d.followUpIncluded);
  }
  if (filter.vibe) {
    const vb = String(filter.vibe).toLowerCase();
    list = list.filter((d) => (d.vibeTags || []).some((t) => t.label.toLowerCase().includes(vb)));
  }

  const sort = filter.sort || 'wait';
  if (sort === 'wait') list.sort((a, b) => a.currentWaitMins - b.currentWaitMins);
  else if (sort === 'distance') list.sort((a, b) => a.distanceKm - b.distanceKm);
  else if (sort === 'fee') list.sort((a, b) => a.consultationFee - b.consultationFee);
  else if (sort === 'rating') list.sort((a, b) => Number(b.ratingAverage) - Number(a.ratingAverage));

  return list;
}

async function resolveDoctorRecord(idOrSlug, geoFilter = {}) {
  let meta = null;
  let doc = null;
  if (mongoose.isValidObjectId(idOrSlug)) {
    doc = await Doctor.findById(idOrSlug).lean();
    if (doc) meta = await DoctorLiveMeta.findOne({ doctorId: doc._id }).lean();
  }
  if (!doc) {
    meta = await DoctorLiveMeta.findOne({ slug: idOrSlug }).lean();
    if (meta) doc = await Doctor.findById(meta.doctorId).lean();
  }
  if (!doc) return null;
  const all = await enrichDoctors(geoFilter);
  return all.find((d) => d.id === String(doc._id)) || null;
}

function buildSlotList(takenSlots = []) {
  const taken = new Set(takenSlots);
  const todaySlots = ['11:45 AM', '12:15 PM', '12:45 PM', '02:00 PM', '04:30 PM', '05:15 PM', '06:00 PM', '07:15 PM', '08:00 PM'];
  const tomorrowSlots = ['09:30 AM', '10:15 AM', '11:00 AM', '12:30 PM', '03:15 PM', '05:00 PM', '06:30 PM'];
  return {
    today: todaySlots.map((time) => ({ time, date: todayISO(0), available: !taken.has(`${todayISO(0)}_${time}`) })),
    tomorrow: tomorrowSlots.map((time) => ({ time, date: todayISO(1), available: !taken.has(`${todayISO(1)}_${time}`) }))
  };
}

// 1. BOOTSTRAP
router.get('/bootstrap', async (req, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const gk = getGuestKey(req, res);
    const cities = await City.find({ active: true }).lean();

    const activeFilter = user
      ? { patientId: user._id, status: { $in: ['confirmed', 'checked_in', 'in_consultation'] } }
      : { 'patientSnapshot.guestKey': gk, status: { $in: ['confirmed', 'checked_in', 'in_consultation'] } };

    let activeAppt = await Appointment.findOne(activeFilter).sort({ createdAt: -1 }).lean();
    if (!activeAppt && !user) {
      const ext = await BookingExtension.findOne({ guestKey: gk }).sort({ createdAt: -1 }).lean();
      if (ext) {
        activeAppt = await Appointment.findOne({
          _id: ext.appointmentId,
          status: { $in: ['confirmed', 'checked_in', 'in_consultation'] }
        }).lean();
      }
    }

    let activeQueue = null;
    if (activeAppt) {
      const df = await DoctorFacility.findById(activeAppt.doctorFacilityId).populate('facilityId').lean();
      const meta = df ? await DoctorLiveMeta.findOne({ doctorId: df.doctorId }).lean() : null;
      const docUser = df ? await Doctor.findById(df.doctorId).populate('userId', 'name').lean() : null;
      activeQueue = {
        bookingId: String(activeAppt._id),
        tokenNo: activeAppt.tokenNo,
        servingToken: meta?.servingToken || Math.max(1, (activeAppt.tokenNo || 14) - 3),
        doctorName: docUser?.userId?.name || 'Dr. Aanya Mehta',
        facilityName: df?.facilityId?.name || 'City Care Hospital',
        timeSlot: activeAppt.timeSlot,
        waitMins: meta?.currentWaitMins ?? 12
      };
    }

    res.json({
      user: user
        ? {
            id: String(user._id),
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: user.role,
            city: user.city || 'Meerut',
            preferences: user.preferences || {},
            familyMembers: user.familyMembers || []
          }
        : null,
      guestKey: gk,
      activeQueue,
      cities
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 1b. MAPS CONFIG (never exposes server-side API keys)
router.get('/maps/config', (_req, res) => {
  const hasGeoapify = Boolean(getGeoapifyKey());
  const hasGoogle = Boolean(getGoogleMapsKey());
  res.json({
    provider: hasGeoapify ? 'geoapify' : (hasGoogle ? 'google' : 'osm'),
    geocoding: hasGeoapify ? 'geoapify' : (hasGoogle ? 'google' : 'nominatim'),
    roadMatrixEta: hasGeoapify || hasGoogle,
    trafficEta: !hasGeoapify && hasGoogle,
    placesAutocomplete: hasGeoapify || hasGoogle
  });
});

// 1c. REVERSE GEOCODING (Google Maps Geocoding API when key is set, else OpenStreetMap Nominatim)
router.get('/geocode', async (req, res) => {
  const coords = parseUserCoords(req.query);
  if (!coords) {
    return res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
  }
  const geoKey = getGeoapifyKey();
  const googleKey = getGoogleMapsKey();
  const cacheKey = `${geoKey ? 'ga' : (googleKey ? 'g' : 'o')}:${coords.lat.toFixed(3)},${coords.lng.toFixed(3)}`;
  if (geocodeCache.has(cacheKey)) {
    return res.json(geocodeCache.get(cacheKey));
  }
  const fallback = {
    city: 'Live GPS',
    area: `${coords.lat.toFixed(3)}, ${coords.lng.toFixed(3)}`,
    lat: coords.lat,
    lng: coords.lng,
    source: 'coords'
  };

  if (geoKey) {
    try {
      const url = `https://api.geoapify.com/v1/geocode/reverse?lat=${encodeURIComponent(coords.lat)}&lon=${encodeURIComponent(coords.lng)}&format=json&apiKey=${encodeURIComponent(geoKey)}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (r.ok) {
        const data = await r.json();
        const first = data.results?.[0];
        if (first) {
          const city = first.city || first.county || first.state_district || first.state || 'Nearby';
          const area = first.suburb || first.neighbourhood || first.district || first.street || first.address_line1 || city;
          const result = {
            city: String(city),
            area: String(area),
            postcode: String(first.postcode || '').replace(/\D/g, '').slice(0, 6) || null,
            lat: coords.lat,
            lng: coords.lng,
            displayName: String(first.formatted || ''),
            source: 'geoapify'
          };
          if (geocodeCache.size > 500) geocodeCache.clear();
          geocodeCache.set(cacheKey, result);
          return res.json(result);
        }
      }
    } catch {
      // Fall through to Google / Nominatim
    }
  }

  if (googleKey) {
    try {
      const gUrl = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(`${coords.lat},${coords.lng}`)}&key=${encodeURIComponent(googleKey)}`;
      const gr = await fetch(gUrl, { signal: AbortSignal.timeout(5000) });
      if (gr.ok) {
        const gData = await gr.json();
        const first = gData.status === 'OK' ? gData.results?.[0] : null;
        if (first) {
          const comps = first.address_components || [];
          const pick = (types) => comps.find((c) => types.some((t) => (c.types || []).includes(t)))?.long_name || '';
          const city = pick(['locality', 'administrative_area_level_2', 'administrative_area_level_1']) || 'Nearby';
          const area = pick(['sublocality_level_1', 'sublocality', 'neighborhood', 'route']) || city;
          const result = {
            city: String(city),
            area: String(area),
            postcode: String(pick(['postal_code']) || '').replace(/\D/g, '').slice(0, 6) || null,
            lat: coords.lat,
            lng: coords.lng,
            displayName: String(first.formatted_address || ''),
            source: 'google'
          };
          if (geocodeCache.size > 500) geocodeCache.clear();
          geocodeCache.set(cacheKey, result);
          return res.json(result);
        }
      }
    } catch {
      // Fall through to Nominatim
    }
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(coords.lat)}&lon=${encodeURIComponent(coords.lng)}&zoom=16&addressdetails=1`;
    const r = await fetch(url, {
      headers: { 'User-Agent': 'WhereismyDr/1.0 (https://whereismydr.vercel.app)' },
      signal: AbortSignal.timeout(5000)
    });
    if (!r.ok) return res.json(fallback);
    const data = await r.json();
    const addr = data.address || {};
    const city = addr.city || addr.town || addr.village || addr.state_district || addr.county || addr.state || 'Nearby';
    const area = addr.suburb || addr.neighbourhood || addr.quarter || addr.road || addr.city_district || addr.town || 'Current Area';
    const result = {
      city: String(city),
      area: String(area),
      postcode: String(addr.postcode || '').replace(/\D/g, '').slice(0, 6) || null,
      lat: coords.lat,
      lng: coords.lng,
      displayName: String(data.display_name || ''),
      source: 'nominatim'
    };
    if (geocodeCache.size > 500) geocodeCache.clear();
    geocodeCache.set(cacheKey, result);
    res.json(result);
  } catch {
    res.json(fallback);
  }
});

// 1c-2. INDIAN PIN CODE -> CITY DETECTOR
router.get('/pincode/:pincode', async (req, res) => {
  const pin = String(req.params.pincode || '').trim();
  if (!isValidIndianPincode(pin)) {
    return res.status(400).json({ error: 'Enter a valid 6-digit Indian PIN code (e.g. 250001).' });
  }
  const result = await lookupIndianPincode(pin);
  if (!result) {
    return res.status(404).json({ error: 'Could not detect city for this PIN code. Enter your city manually.' });
  }
  res.json(result);
});

// 1d. PLACES AUTOCOMPLETE PROXY (Google Places API when GOOGLE_MAPS_API_KEY is configured)
router.get('/places', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ suggestions: [] });
  const geoKey = getGeoapifyKey();
  if (geoKey) {
    try {
      const url = `https://api.geoapify.com/v1/geocode/autocomplete?text=${encodeURIComponent(q)}&format=json&limit=6&apiKey=${encodeURIComponent(geoKey)}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (r.ok) {
        const data = await r.json();
        const suggestions = (data.results || []).map((p) => ({
          name: p.name || p.address_line1 || p.suburb || p.city || q,
          address: p.formatted || '',
          lat: Number(p.lat),
          lng: Number(p.lon)
        })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
        return res.json({ source: 'geoapify', suggestions });
      }
    } catch {
      return res.status(502).json({ error: 'Geoapify places lookup unavailable.', suggestions: [] });
    }
  }

  const key = getGoogleMapsKey();
  if (!key) {
    return res.status(501).json({
      error: 'GEOAPIFY_API_KEY (or GOOGLE_MAPS_API_KEY) is not configured yet.',
      suggestions: []
    });
  }
  try {
    const url = `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(q)}&key=${encodeURIComponent(key)}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return res.status(502).json({ error: 'Places lookup failed.', suggestions: [] });
    const data = await r.json();
    const suggestions = (data.results || []).slice(0, 6).map((p) => ({
      name: p.name,
      address: p.formatted_address,
      lat: p.geometry?.location?.lat,
      lng: p.geometry?.location?.lng
    })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    res.json({ source: 'google', suggestions });
  } catch {
    res.status(502).json({ error: 'Places lookup unavailable.', suggestions: [] });
  }
});

// 2. DOCTORS LIST & SINGLE PROFILE
router.get('/doctors', async (req, res) => {
  try {
    const doctors = await enrichDoctors(req.query);
    res.json({ doctors, count: doctors.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/doctors/:idOrSlug', async (req, res) => {
  try {
    const doctor = await resolveDoctorRecord(req.params.idOrSlug, { lat: req.query.lat, lng: req.query.lng });
    if (!doctor) return res.status(404).json({ error: 'Doctor not found' });

    const user = await resolveCurrentUser(req);
    const gk = getGuestKey(req, res);

    const appts = doctor.doctorFacilityId
      ? await Appointment.find({
          doctorFacilityId: doctor.doctorFacilityId,
          status: { $in: ['confirmed', 'checked_in', 'in_consultation'] }
        }).select('appointmentDate timeSlot').lean()
      : [];
    const taken = appts.map((a) => `${a.appointmentDate}_${a.timeSlot}`);
    const slots = buildSlotList(taken);

    const rawReviews = await Review.find({ doctorId: doctor.id, status: { $ne: 'hidden' } })
      .populate('patientId', 'name')
      .sort({ createdAt: -1 })
      .lean();
    const vibeMetas = await ReviewVibeMeta.find({ doctorId: doctor.id }).sort({ createdAt: -1 }).lean();

    const metaByReviewId = new Map(vibeMetas.filter((v) => v.reviewId).map((v) => [String(v.reviewId), v]));
    const combinedReviews = rawReviews.map((r) => {
      const vm = metaByReviewId.get(String(r._id));
      return {
        id: String(r._id),
        author: vm?.anonymous ? 'Verified Patient (Anonymous)' : (r.patientId?.name || vm?.reviewerName || 'Verified Patient'),
        rating: r.rating,
        comment: r.comment,
        vibeTags: vm?.vibeTags?.length ? vm.vibeTags : (r.tags || []),
        waitAccuracy: vm?.waitAccuracy || 'exact',
        waitReportedMins: vm?.waitReportedMins || doctor.avgWaitMins,
        doctorReply: r.doctorReply || '',
        createdAt: r.createdAt
      };
    });

    for (const vm of vibeMetas) {
      if (!vm.reviewId) {
        combinedReviews.push({
          id: String(vm._id),
          author: vm.anonymous ? 'Verified Patient (Anonymous)' : (vm.reviewerName || 'Verified Patient'),
          rating: 5,
          comment: `Visited with ${vm.waitReportedMins} min actual wait (${vm.waitAccuracy === 'shorter' ? 'faster than estimated' : 'accurate queue ETA'}).`,
          vibeTags: vm.vibeTags || [],
          waitAccuracy: vm.waitAccuracy,
          waitReportedMins: vm.waitReportedMins,
          doctorReply: '',
          createdAt: vm.createdAt
        });
      }
    }

    const saved = await SavedItem.findOne({
      doctorId: doctor.id,
      ...(user ? { userId: user._id } : { guestKey: gk })
    }).lean();

    res.json({
      doctor,
      slots,
      reviews: combinedReviews,
      isSaved: Boolean(saved),
      savedListName: saved?.listName || null
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. SPECIALTIES DIRECTORY & CATEGORY
router.get('/specialties', async (_req, res) => {
  try {
    const specs = await Specialty.find({ active: true }).lean();
    const doctors = await enrichDoctors({});
    const enriched = specs.map((s) => {
      const matched = doctors.filter((d) => d.specialtySlug === s.slug);
      const avgFee = matched.length
        ? Math.round(matched.reduce((sum, d) => sum + d.consultationFee, 0) / matched.length)
        : 500;
      const openCount = matched.filter((d) => d.statusMode === 'open').length;
      return {
        id: String(s._id),
        slug: s.slug,
        name: s.name,
        summary: s.summary,
        symptoms: s.symptoms || [],
        category: SPECIALTY_CATEGORY_MAP[s.slug] || 'Specialists',
        icon: SPECIALTY_ICON_MAP[s.slug] || '🩺',
        avgFee,
        doctorCount: matched.length,
        openCount
      };
    });
    res.json({ specialties: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/specialties/:slug', async (req, res) => {
  try {
    const spec = await Specialty.findOne({ slug: req.params.slug }).lean();
    if (!spec) return res.status(404).json({ error: 'Specialty not found' });
    const doctors = await enrichDoctors({ specialty: spec.slug, sort: req.query.sort || 'wait', lat: req.query.lat, lng: req.query.lng });
    const avgFee = doctors.length
      ? Math.round(doctors.reduce((s, d) => s + d.consultationFee, 0) / doctors.length)
      : 500;
    const fastestWait = doctors.length ? Math.min(...doctors.map((d) => d.currentWaitMins)) : 12;

    res.json({
      specialty: {
        id: String(spec._id),
        slug: spec.slug,
        name: spec.name,
        summary: spec.summary,
        symptoms: spec.symptoms || [],
        category: SPECIALTY_CATEGORY_MAP[spec.slug] || 'Specialists',
        icon: SPECIALTY_ICON_MAP[spec.slug] || '🩺',
        avgFee,
        fastestWait
      },
      doctors
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. SMART SYMPTOM MATCHER
router.post('/symptoms/match', async (req, res) => {
  try {
    const { query = '', duration = '1-3 days', severity = 'mild', bodyArea = '' } = req.body || {};
    const combined = `${query} ${bodyArea}`.toLowerCase();

    const redFlags = ['chest pain', 'difficulty breathing', 'shortness of breath', 'unconscious', 'heavy bleeding', 'stroke', 'seizure', 'accident'];
    const isEmergency = severity === 'emergency' || severity === 'severe' && redFlags.some((f) => combined.includes(f)) || redFlags.some((f) => combined.includes(f));

    if (isEmergency) {
      const hospitals = await Facility.find({ status: 'active', emergency24x7: true }).lean();
      return res.json({
        emergencyAlert: true,
        headline: 'These symptoms may need immediate in-person ER evaluation',
        guidance: 'Please call 112 or head to the nearest 24/7 Emergency department right away instead of waiting for a routine clinic slot.',
        hospitals: hospitals.map((h) => ({
          id: String(h._id),
          name: h.name,
          address: h.address,
          phone: h.ambulancePhone || h.phone,
          etaMins: 6
        })),
        doctors: []
      });
    }

    const rules = [
      { keys: ['acne', 'pimple', 'skin', 'rash', 'hair', 'scalp', 'eczema', 'itch'], slug: 'dermatology', title: 'Dermatologist', reason: 'Skin breakouts, rashes & scalp flare-ups are best evaluated visually by a skin specialist.' },
      { keys: ['anxiety', 'stress', 'burnout', 'sleep', 'insomnia', 'sad', 'panic', 'mental', 'overwhelmed'], slug: 'mental-health', title: 'Psychiatrist & Therapist', reason: 'Safe, confidential mental wellness guidance for anxiety, sleep disruption & burnout recovery.' },
      { keys: ['tooth', 'wisdom', 'gum', 'jaw', 'cavity', 'dental', 'molar'], slug: 'dental', title: 'Dentist', reason: 'Tooth sensitivity, swelling & wisdom tooth pain need targeted dental X-ray/exam.' },
      { keys: ['eye', 'vision', 'blurry', 'dry eyes', 'screen', 'squint', 'red eye'], slug: 'ophthalmology', title: 'Eye Specialist', reason: 'Vision strain, headaches around the eyes & dryness benefit from quick optical checks.' },
      { keys: ['period', 'pcos', 'cramps', 'uti', 'cycle', 'women', 'pelvic'], slug: 'gynecology', title: "Women's Health Specialist (OB-GYN)", reason: 'Cycle irregularities, cramps & UTI symptoms need calm, judgment-free OB-GYN care.' },
      { keys: ['knee', 'back', 'neck', 'shoulder', 'ankle', 'sprain', 'joint', 'muscle', 'sports'], slug: 'orthopedics', title: 'Orthopedic & Sports Doctor', reason: 'Joint stiffness, sports sprains & tech-neck recover fastest with structured ortho guidance.' },
      { keys: ['headache', 'migraine', 'sinus', 'ear', 'throat', 'tonsil', 'vertigo', 'dizzy', 'blocked nose'], slug: 'ent', title: 'ENT Specialist', reason: 'Sinus pressure, throbbing headaches around cheekbones & ear blockages match ENT care.' },
      { keys: ['fever', 'cold', 'flu', 'cough', 'viral', 'weak', 'stomach', 'chills'], slug: 'general-medicine', title: 'General Physician', reason: 'Fast viral triage, temperature assessment & recovery prescriptions happen fastest here.' }
    ];

    let matched = rules.find((r) => r.keys.some((k) => combined.includes(k)));
    if (!matched) {
      matched = rules[rules.length - 1];
    }

    const doctors = await enrichDoctors({ specialty: matched.slug, sort: 'wait' });
    res.json({
      emergencyAlert: false,
      recommendedSpecialtySlug: matched.slug,
      recommendedTitle: matched.title,
      headline: `Looks like you need a ${matched.title}`,
      reason: matched.reason,
      triageSummary: { duration, severity, note: query || bodyArea || 'General check' },
      careTips: [
        severity === 'moderate' ? 'Prefer a same-day open queue slot or quick Video triage today.' : 'Booking an open slot within 24 hours prevents escalation.',
        'Carry recent medications or photos of flare-ups if applicable.'
      ],
      doctors: doctors.slice(0, 4)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. CLINICS, HOSPITALS & DIAGNOSTIC LABS
router.get('/facilities', async (req, res) => {
  try {
    const userCoords = parseUserCoords(req.query);
    const facs = await Facility.find({ status: 'active' }).lean();
    const metas = await FacilityLiveMeta.find({}).lean();
    const metaByFac = new Map(metas.map((m) => [String(m.facilityId), m]));
    const docs = await enrichDoctors({});

    let list = facs.map((f) => {
      const m = metaByFac.get(String(f._id)) || {};
      const facDocs = docs.filter((d) =>
        (d.facility && d.facility.id === String(f._id)) ||
        (d.allFacilities || []).some((af) => af.facilityId === String(f._id))
      );
      return {
        id: String(f._id),
        slug: m.slug || String(f._id),
        name: f.name,
        category: m.category || (f.type === 'hospital' ? 'hospital' : 'clinic'),
        address: f.address,
        locality: f.locality,
        city: f.city,
        phone: f.phone,
        ambulancePhone: f.ambulancePhone || f.phone,
        description: f.description || '',
        emergency24x7: Boolean(f.emergency24x7),
        amenities: f.amenities || [],
        insurance: f.insurance || [],
        photos: f.photos && f.photos.length ? f.photos : ['/assets/images/clinic-lobby.jpg'],
        cleanlinessRating: m.cleanlinessRating || 4.8,
        labHomeCollection: Boolean(m.labHomeCollection),
        parkingAvailable: m.parkingAvailable !== false,
        wheelchairAccess: m.wheelchairAccess !== false,
        emergencyWaitMins: m.emergencyWaitMins ?? 6,
        erBedsAvailable: m.erBedsAvailable ?? 4,
        doctorsOnDutyCount: facDocs.length || m.doctorsOnDutyCount || 3,
        ...(() => {
          const resolvedCoords = resolveEntityCoords(f, m);
          if (userCoords) {
            const dist = haversineKm(userCoords.lat, userCoords.lng, resolvedCoords.lat, resolvedCoords.lng);
            return { distanceKm: dist, etaMins: estimateEtaMins(dist), distanceSource: 'gps', mapCoords: resolvedCoords };
          }
          return { distanceKm: m.distanceKm ?? 1.6, etaMins: m.etaMins ?? 7, distanceSource: 'default', mapCoords: resolvedCoords };
        })(),
        testsOffered: m.testsOffered || [],
        doctors: facDocs
      };
    });

    if (req.query.category && req.query.category !== 'all') {
      list = list.filter((f) => f.category === req.query.category);
    }
    if (req.query.emergencyOnly === 'true') {
      list = list.filter((f) => f.emergency24x7 || f.category === 'hospital' || f.emergencyWaitMins > 0);
    }
    if (req.query.homeCollection === 'true') {
      list = list.filter((f) => f.labHomeCollection);
    }
    if (req.query.q) {
      const q = String(req.query.q).toLowerCase();
      list = list.filter((f) =>
        [f.name, f.locality, f.address, ...(f.amenities || []), ...(f.testsOffered || [])].some((v) => String(v).toLowerCase().includes(q))
      );
    }

    if (userCoords) {
      list = await applyGoogleDistanceMatrix(userCoords, list);
    }
    list.sort((a, b) => a.distanceKm - b.distanceKm);
    res.json({ facilities: list });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/facilities/:idOrSlug', async (req, res) => {
  try {
    let meta = null;
    let fac = null;
    if (mongoose.isValidObjectId(req.params.idOrSlug)) {
      fac = await Facility.findById(req.params.idOrSlug).lean();
      if (fac) meta = await FacilityLiveMeta.findOne({ facilityId: fac._id }).lean();
    }
    if (!fac) {
      meta = await FacilityLiveMeta.findOne({ slug: req.params.idOrSlug }).lean();
      if (meta) fac = await Facility.findById(meta.facilityId).lean();
    }
    if (!fac) return res.status(404).json({ error: 'Clinic or hospital not found' });

    const userCoords = parseUserCoords(req.query);
    const allDocs = await enrichDoctors({ lat: req.query.lat, lng: req.query.lng });
    const doctors = allDocs.filter((d) =>
      (d.facility && d.facility.id === String(fac._id)) ||
      (d.allFacilities || []).some((af) => af.facilityId === String(fac._id))
    );

    res.json({
      facility: {
        id: String(fac._id),
        slug: meta?.slug || String(fac._id),
        name: fac.name,
        category: meta?.category || fac.type,
        address: fac.address,
        locality: fac.locality,
        city: fac.city,
        phone: fac.phone,
        email: fac.email,
        ambulancePhone: fac.ambulancePhone || fac.phone,
        description: fac.description || '',
        emergency24x7: Boolean(fac.emergency24x7),
        amenities: fac.amenities || [],
        insurance: fac.insurance || [],
        photos: fac.photos && fac.photos.length ? fac.photos : ['/assets/images/clinic-lobby.jpg', '/assets/images/clinic-exam-room.jpg', '/assets/images/hospital-exterior.jpg'],
        cleanlinessRating: meta?.cleanlinessRating || 4.8,
        labHomeCollection: Boolean(meta?.labHomeCollection),
        parkingAvailable: meta?.parkingAvailable !== false,
        wheelchairAccess: meta?.wheelchairAccess !== false,
        emergencyWaitMins: meta?.emergencyWaitMins ?? 5,
        erBedsAvailable: meta?.erBedsAvailable ?? 6,
        doctorsOnDutyCount: doctors.length || meta?.doctorsOnDutyCount || 3,
        ...(await (async () => {
          const resolvedCoords = resolveEntityCoords(fac, meta);
          if (userCoords) {
            const baseDist = haversineKm(userCoords.lat, userCoords.lng, resolvedCoords.lat, resolvedCoords.lng);
            const [routed] = await applyGoogleDistanceMatrix(userCoords, [{
              distanceKm: baseDist,
              etaMins: estimateEtaMins(baseDist),
              distanceSource: 'gps',
              mapCoords: resolvedCoords
            }]);
            return {
              distanceKm: routed.distanceKm,
              etaMins: routed.etaMins,
              distanceSource: routed.distanceSource,
              mapCoords: resolvedCoords
            };
          }
          return {
            distanceKm: meta?.distanceKm ?? 1.4,
            etaMins: meta?.etaMins ?? 6,
            distanceSource: 'default',
            mapCoords: resolvedCoords
          };
        })()),
        testsOffered: meta?.testsOffered || []
      },
      doctors
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. PHARMACIES
router.get('/pharmacies', async (req, res) => {
  try {
    const userCoords = parseUserCoords(req.query);
    let list = await Pharmacy.find({}).sort({ distanceKm: 1 }).lean();
    if (userCoords) {
      list = list.map((p) => {
        const coords = resolveEntityCoords(null, p);
        const dist = haversineKm(userCoords.lat, userCoords.lng, coords.lat, coords.lng);
        return { ...p, distanceKm: dist, etaMins: estimateEtaMins(dist), distanceSource: 'gps', mapCoords: coords };
      });
      list = await applyGoogleDistanceMatrix(userCoords, list);
      list.sort((a, b) => a.distanceKm - b.distanceKm);
    }
    if (req.query.openNow === 'true') list = list.filter((p) => p.openNow);
    if (req.query.open24x7 === 'true') list = list.filter((p) => p.open24x7);
    if (req.query.deliveryOnly === 'true') list = list.filter((p) => p.homeDelivery);
    if (req.query.q) {
      const q = String(req.query.q).toLowerCase();
      list = list.filter((p) =>
        [p.name, p.locality, p.address, ...(p.stockTags || [])].some((v) => String(v).toLowerCase().includes(q))
      );
    }
    res.json({ pharmacies: list });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. BOOKING CHECKOUT & LIVE QUEUE TRACKER
router.post('/bookings', async (req, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const gk = getGuestKey(req, res);
    const {
      doctorId,
      doctorFacilityId: requestedDfId,
      visitMode = 'in_clinic',
      appointmentDate = todayISO(0),
      timeSlot = 'Live Queue (Next)',
      patientName,
      patientPhone,
      relation = 'Self',
      reason = '',
      paymentMethod = 'clinic'
    } = req.body || {};

    if (!doctorId) return res.status(400).json({ error: 'doctorId is required' });
    const doctor = await resolveDoctorRecord(doctorId);
    if (!doctor || !doctor.doctorFacilityId) {
      return res.status(404).json({ error: 'Doctor slot profile not found' });
    }

    const chosenFacility = requestedDfId
      ? (doctor.allFacilities || []).find((af) => af.doctorFacilityId === String(requestedDfId))
      : null;
    const chosenDfId = chosenFacility ? chosenFacility.doctorFacilityId : doctor.doctorFacilityId;
    const chosenFacilityName = chosenFacility?.name || doctor.facility?.name || 'Verified Clinic';
    const baseFee = chosenFacility?.consultationFee || doctor.consultationFee;

    const baseToken = await allocateNextToken(chosenDfId, appointmentDate, (doctor.servingToken || 10) + 1);
    const uniqueSuffix = crypto.randomBytes(3).toString('hex');
    const slotKey = `${chosenDfId}_${appointmentDate}_${uniqueSuffix}`;

    const patientUserId = user?._id || (await User.findOne({ email: 'patient@whereismydoc.test' }).select('_id').lean())?._id;
    const fee = visitMode === 'video' ? doctor.telehealthFee : baseFee;

    const appt = await Appointment.create({
      patientId: patientUserId,
      doctorFacilityId: chosenDfId,
      appointmentDate,
      timeSlot: visitMode === 'live_queue' ? 'Live Queue (Instant)' : timeSlot,
      slotKey,
      tokenNo: baseToken,
      status: 'confirmed',
      patientSnapshot: {
        name: (patientName || user?.name || 'Guest Patient').trim(),
        phone: (patientPhone || user?.phone || '+91 98110 00000').trim(),
        relation
      },
      reason: String(reason || '').slice(0, 220),
      paymentMethod: visitMode === 'video' ? 'online' : paymentMethod,
      feeSnapshot: fee,
      source: 'online'
    });

    await DoctorLiveMeta.updateOne(
      { doctorId: doctor.id },
      { $inc: { queueCount: 1, currentWaitMins: 4 } }
    );

    const videoRoomCode = visitMode === 'video' ? `WMD-VID-${baseToken}-${uniqueSuffix.toUpperCase()}` : '';
    await BookingExtension.create({
      appointmentId: appt._id,
      guestKey: user ? undefined : gk,
      visitMode,
      notifyWhatsApp: true,
      notifyPush: true,
      leaveInMins: Math.max(4, doctor.currentWaitMins - doctor.etaMins + 4),
      videoRoomCode
    });

    res.status(201).json({
      booking: {
        id: String(appt._id),
        tokenNo: appt.tokenNo,
        status: appt.status,
        visitMode,
        appointmentDate: appt.appointmentDate,
        timeSlot: appt.timeSlot,
        feeSnapshot: appt.feeSnapshot,
        paymentMethod: appt.paymentMethod,
        patientSnapshot: appt.patientSnapshot,
        videoRoomCode,
        doctorName: doctor.name,
        doctorSlug: doctor.slug,
        facilityName: chosenFacilityName
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function buildBookingPayload(apptId, req) {
  let appt = null;
  if (apptId === 'active') {
    const user = await resolveCurrentUser(req);
    const gk = req.cookies?.wmd_guest || 'default_guest';
    const filter = user
      ? { patientId: user._id, status: { $in: ['confirmed', 'checked_in', 'in_consultation'] } }
      : { status: { $in: ['confirmed', 'checked_in', 'in_consultation'] } };
    appt = await Appointment.findOne(filter).sort({ createdAt: -1 }).lean();
    if (!appt) {
      const ext = await BookingExtension.findOne({ guestKey: gk }).sort({ createdAt: -1 }).lean();
      if (ext) appt = await Appointment.findById(ext.appointmentId).lean();
    }
  } else if (mongoose.isValidObjectId(apptId)) {
    appt = await Appointment.findById(apptId).lean();
  }
  if (!appt) return null;

  const df = await DoctorFacility.findById(appt.doctorFacilityId).populate('facilityId').lean();
  const doc = df ? await resolveDoctorRecord(String(df.doctorId)) : null;
  const ext = await BookingExtension.findOne({ appointmentId: appt._id }).lean();

  const servingToken = doc?.servingToken || Math.max(1, (appt.tokenNo || 14) - 2);
  const aheadCount = appt.status === 'in_consultation' ? 0 : Math.max(1, (appt.tokenNo || 14) - servingToken);
  const estWaitMins = appt.status === 'completed' || appt.status === 'cancelled'
    ? 0
    : Math.max(2, aheadCount * 4 + (ext?.pushedBackCount || 0) * 5);
  const travelMins = doc?.etaMins || 6;
  const leaveInMins = Math.max(0, estWaitMins - travelMins);

  let stepIndex = 1;
  if (appt.status === 'in_consultation') stepIndex = 3;
  else if (appt.status === 'checked_in' || leaveInMins <= 5) stepIndex = 2;
  else if (appt.status === 'completed') stepIndex = 3;

  return {
    id: String(appt._id),
    tokenNo: appt.tokenNo || 14,
    servingToken,
    aheadCount,
    estWaitMins,
    travelMins,
    leaveInMins,
    stepIndex,
    status: appt.status,
    appointmentDate: appt.appointmentDate,
    timeSlot: appt.timeSlot,
    feeSnapshot: appt.feeSnapshot ?? doc?.consultationFee ?? 500,
    paymentMethod: appt.paymentMethod || 'clinic',
    patientSnapshot: appt.patientSnapshot || { name: 'Patient', phone: '' },
    reason: appt.reason || '',
    visitMode: ext?.visitMode || 'in_clinic',
    notifyWhatsApp: ext?.notifyWhatsApp ?? true,
    notifyPush: ext?.notifyPush ?? true,
    notifySMS: ext?.notifySMS ?? false,
    pushedBackCount: ext?.pushedBackCount || 0,
    reviewed: Boolean(ext?.reviewed),
    videoRoomCode: ext?.videoRoomCode || '',
    qrPayload: `WMD|BOOKING:${appt._id}|TOKEN:${appt.tokenNo}|DATE:${appt.appointmentDate}`,
    doctor: doc,
    facility: df?.facilityId || doc?.facility || null
  };
}

router.get('/bookings/:id', async (req, res) => {
  try {
    const payload = await buildBookingPayload(req.params.id, req);
    if (!payload) return res.status(404).json({ error: 'Booking not found' });
    res.json({ booking: payload });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/bookings/:id/track', async (req, res) => {
  try {
    const payload = await buildBookingPayload(req.params.id, req);
    if (!payload) return res.status(404).json({ error: 'Queue ticket not found' });
    res.json({ tracking: payload });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/bookings/:id/action', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid booking id' });
    }
    const appt = await Appointment.findById(req.params.id);
    if (!appt) return res.status(404).json({ error: 'Booking not found' });

    const { action, notifyWhatsApp, notifyPush, notifySMS, timeSlot, appointmentDate } = req.body || {};
    let ext = await BookingExtension.findOne({ appointmentId: appt._id });
    if (!ext) ext = await BookingExtension.create({ appointmentId: appt._id });

    if (action === 'push_back_one_slot') {
      const currentToken = appt.tokenNo || 14;
      const laterAppts = await Appointment.find({
        doctorFacilityId: appt.doctorFacilityId,
        appointmentDate: appt.appointmentDate,
        tokenNo: { $gt: currentToken }
      }).select('tokenNo').lean();
      const takenTokens = new Set(laterAppts.map((a) => a.tokenNo));
      let nextToken = currentToken + 1;
      while (takenTokens.has(nextToken)) nextToken += 1;
      appt.tokenNo = nextToken;
      ext.pushedBackCount = (ext.pushedBackCount || 0) + 1;
      await appt.save();
      await ext.save();
      const counterKey = `token:${appt.doctorFacilityId}:${appt.appointmentDate}`;
      await Counter.updateOne(
        { key: counterKey },
        { $max: { value: nextToken }, $setOnInsert: { key: counterKey } },
        { upsert: true }
      );
    } else if (action === 'cancel') {
      appt.status = 'cancelled';
      await appt.save();
      const df = await DoctorFacility.findById(appt.doctorFacilityId).lean();
      if (df) {
        await DoctorLiveMeta.updateOne({ doctorId: df.doctorId, queueCount: { $gt: 0 } }, { $inc: { queueCount: -1 } });
      }
    } else if (action === 'check_in') {
      appt.status = 'checked_in';
      appt.checkedInAt = new Date();
      await appt.save();
    } else if (action === 'reschedule') {
      if (timeSlot) appt.timeSlot = timeSlot;
      if (appointmentDate) appt.appointmentDate = appointmentDate;
      appt.status = 'confirmed';
      await appt.save();
    } else if (action === 'toggle_alerts') {
      if (typeof notifyWhatsApp === 'boolean') ext.notifyWhatsApp = notifyWhatsApp;
      if (typeof notifyPush === 'boolean') ext.notifyPush = notifyPush;
      if (typeof notifySMS === 'boolean') ext.notifySMS = notifySMS;
      await ext.save();
    }

    const updated = await buildBookingPayload(String(appt._id), req);
    res.json({ ok: true, tracking: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 8. VIBE REVIEWS
router.post('/reviews', async (req, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const {
      bookingId,
      doctorId,
      rating = 5,
      waitAccuracy = 'exact',
      waitReportedMins = 12,
      vibeTags = [],
      comment = '',
      anonymous = false
    } = req.body || {};

    let resolvedDoctorId = doctorId;
    let appt = null;
    if (bookingId && mongoose.isValidObjectId(bookingId)) {
      appt = await Appointment.findById(bookingId).lean();
      if (appt) {
        const df = await DoctorFacility.findById(appt.doctorFacilityId).lean();
        if (df) resolvedDoctorId = String(df.doctorId);
      }
    }
    if (!resolvedDoctorId) return res.status(400).json({ error: 'doctorId or bookingId is required' });

    const doc = await resolveDoctorRecord(resolvedDoctorId);
    if (!doc) return res.status(404).json({ error: 'Doctor not found' });

    const numericRating = Math.min(5, Math.max(1, Number(rating) || 5));
    let reviewDoc = null;
    let isNewRating = true;
    const authorId = user?._id || appt?.patientId || (await User.findOne({ email: 'patient@whereismydoc.test' }).select('_id').lean())?._id;
    if (authorId && appt) {
      reviewDoc = await Review.findOne({ appointmentId: appt._id });
      if (reviewDoc) {
        isNewRating = false;
        reviewDoc.rating = numericRating;
        reviewDoc.comment = String(comment || '').slice(0, 280);
        reviewDoc.tags = vibeTags;
        reviewDoc.status = 'visible';
        await reviewDoc.save();
      } else {
        reviewDoc = await Review.create({
          patientId: authorId,
          doctorId: doc.id,
          appointmentId: appt._id,
          rating: numericRating,
          comment: String(comment || '').slice(0, 280),
          tags: vibeTags,
          status: 'visible'
        });
      }
    }

    const vibeMeta = await ReviewVibeMeta.create({
      reviewId: reviewDoc?._id,
      appointmentId: appt?._id,
      doctorId: doc.id,
      waitAccuracy,
      waitReportedMins: Number(waitReportedMins) || 12,
      vibeTags,
      anonymous: Boolean(anonymous),
      reviewerName: anonymous ? 'Anonymous' : (user?.name || appt?.patientSnapshot?.name || 'Verified Patient')
    });

    if (appt) {
      await BookingExtension.updateOne({ appointmentId: appt._id }, { $set: { reviewed: true } }, { upsert: true });
    }

    // Update live Vibe Tag counts on DoctorLiveMeta
    const liveMeta = await DoctorLiveMeta.findOne({ doctorId: doc.id });
    if (liveMeta) {
      const tagMap = new Map((liveMeta.vibeTags || []).map((t) => [t.label, t]));
      const emojiLookup = {
        'Explains Clearly': '✨',
        'Judgment-Free': '🧠',
        'On-Time': '⏱️',
        'Clean Clinic': '🧼',
        'Fair Fees': '💸',
        'No Pushy Upsells': '🫶'
      };
      for (const label of vibeTags) {
        if (tagMap.has(label)) {
          tagMap.get(label).count += 1;
        } else {
          tagMap.set(label, { label, emoji: emojiLookup[label] || '✨', count: 1, percent: 94 });
        }
      }
      liveMeta.vibeTags = Array.from(tagMap.values());
      await liveMeta.save();
    }

    // Update doctor's rating count & weighted average
    if (isNewRating) {
      const prevCount = Number(doc.ratingCount || 0);
      const prevAvg = Number(doc.ratingAverage || 4.8);
      const nextCount = prevCount + 1;
      const nextAvg = Math.round(((prevAvg * prevCount + numericRating) / nextCount) * 10) / 10;
      await Doctor.updateOne({ _id: doc.id }, { $set: { ratingCount: nextCount, ratingAverage: nextAvg } });
    }

    res.status(201).json({ ok: true, review: vibeMeta, reviewId: reviewDoc ? String(reviewDoc._id) : null, doctorSlug: doc.slug });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 9. DASHBOARD, APPOINTMENTS, SAVED, VAULT RECORDS & SETTINGS
router.get('/dashboard', async (req, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const gk = getGuestKey(req, res);
    const doctors = await enrichDoctors({});
    const docByDf = new Map(doctors.filter((d) => d.doctorFacilityId).map((d) => [d.doctorFacilityId, d]));
    const docById = new Map(doctors.map((d) => [d.id, d]));

    if (!user) {
      return res.status(401).json({ error: 'Sign in required.' });
    }
    const apptFilter = { patientId: user._id };

    const appts = await Appointment.find(apptFilter).sort({ createdAt: -1 }).limit(20).lean();
    const extList = await BookingExtension.find({ appointmentId: { $in: appts.map((a) => a._id) } }).lean();
    const extByAppt = new Map(extList.map((e) => [String(e.appointmentId), e]));

    const formattedAppts = appts.map((a) => {
      const d = docByDf.get(String(a.doctorFacilityId)) || doctors[0];
      const ext = extByAppt.get(String(a._id));
      return {
        id: String(a._id),
        tokenNo: a.tokenNo,
        status: a.status,
        appointmentDate: a.appointmentDate,
        timeSlot: a.timeSlot,
        feeSnapshot: a.feeSnapshot || d?.consultationFee || 500,
        visitMode: ext?.visitMode || 'in_clinic',
        reviewed: Boolean(ext?.reviewed),
        doctorId: d?.id,
        doctorSlug: d?.slug,
        doctorName: d?.name || 'Verified Doctor',
        specialty: d?.specialty || 'General',
        doctorPhoto: d?.photo || '/assets/images/dr-aanya-mehta.jpg',
        facilityName: d?.facility?.name || 'Clinic',
        servingToken: d?.servingToken || 11,
        currentWaitMins: d?.currentWaitMins ?? 12
      };
    });

    const spotlight = formattedAppts.find((a) => ['confirmed', 'checked_in', 'in_consultation'].includes(a.status)) || null;

    const ownerFilter = { userId: user._id };
    const savedRaw = await SavedItem.find(ownerFilter).lean();
    const savedDoctors = savedRaw
      .map((s) => {
        const d = docById.get(String(s.doctorId));
        return d ? { ...d, listName: s.listName, savedId: String(s._id) } : null;
      })
      .filter(Boolean);

    const records = await HealthRecord.find(ownerFilter).sort({ recordDate: -1, createdAt: -1 }).lean();

    res.json({
      isAuthenticated: true,
      user,
      spotlight,
      appointments: formattedAppts,
      savedDoctors,
      records
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// SAVED / FAVORITES
router.post('/saved', async (req, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const gk = getGuestKey(req, res);
    const { doctorId, listName = 'My Regulars', action = 'toggle' } = req.body || {};
    if (!doctorId) return res.status(400).json({ error: 'doctorId required' });

    const doc = await resolveDoctorRecord(doctorId);
    if (!doc) return res.status(404).json({ error: 'Doctor not found' });

    const filter = {
      doctorId: doc.id,
      ...(user ? { userId: user._id } : { guestKey: gk })
    };
    const existing = await SavedItem.findOne(filter);

    if (action === 'remove' || (action === 'toggle' && existing)) {
      if (existing) await SavedItem.deleteOne({ _id: existing._id });
      return res.json({ saved: false });
    }

    if (existing) {
      existing.listName = listName;
      await existing.save();
    } else {
      await SavedItem.create({
        ...(user ? { userId: user._id } : { guestKey: gk }),
        doctorId: doc.id,
        listName
      });
    }
    res.json({ saved: true, listName });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// VAULT RECORDS
router.get('/records', async (req, res) => {
  try {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required.' });
    const filter = { userId: user._id };
    if (req.query.category && req.query.category !== 'all') filter.category = req.query.category;
    const records = await HealthRecord.find(filter).sort({ createdAt: -1 }).lean();
    res.json({ records });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/records', upload.single('file'), async (req, res) => {
  try {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required.' });
    const { title, category = 'prescription', doctorName = '', facilityName = '', recordDate = todayISO(0), notes = '' } = req.body || {};
    if (!title) return res.status(400).json({ error: 'Record title is required' });

    const record = await HealthRecord.create({
      userId: user._id,
      title: String(title).trim(),
      category,
      doctorName: doctorName || 'Self-Uploaded',
      facilityName: facilityName || 'Personal Health Vault',
      recordDate,
      fileUrl: req.file ? `/uploads/${req.file.filename}` : '',
      fileType: req.file ? path.extname(req.file.originalname).replace('.', '').toUpperCase() || 'FILE' : 'PDF',
      notes
    });
    res.status(201).json({ record });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/records/:id/share', async (req, res) => {
  try {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required.' });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid record id' });
    const token = crypto.randomBytes(12).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000);
    const rec = await HealthRecord.findOneAndUpdate(
      { _id: req.params.id, userId: user._id },
      { $set: { shareToken: token, shareExpiresAt: expiresAt } },
      { new: true }
    ).lean();
    if (!rec) return res.status(404).json({ error: 'Record not found' });
    res.json({ shareUrl: `/api/wmd/records/shared/${token}`, expiresAt });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/records/shared/:token', async (req, res) => {
  try {
    const rec = await HealthRecord.findOne({ shareToken: req.params.token }).lean();
    if (!rec || (rec.shareExpiresAt && new Date(rec.shareExpiresAt).getTime() < Date.now())) {
      return res.status(404).json({ error: 'Share link expired or invalid' });
    }
    res.json({ sharedRecord: { title: rec.title, category: rec.category, doctorName: rec.doctorName, facilityName: rec.facilityName, recordDate: rec.recordDate, notes: rec.notes, expiresAt: rec.shareExpiresAt } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/records/:id', async (req, res) => {
  try {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required.' });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid record id' });
    await HealthRecord.deleteOne({ _id: req.params.id, userId: user._id });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// SETTINGS & PREFERENCES
router.post('/user/preferences', async (req, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const { city, savedLocation, theme, alertChannel, notifications, familyMember, removeFamilyName, name, phone } = req.body || {};
    if (user) {
      const updates = {};
      if (city) updates.city = city;
      if (name) updates.name = name;
      if (phone) updates.phone = phone;
      const u = await User.findById(user._id);
      if (u) {
        if (city) u.city = city;
        if (name) u.name = name;
        if (phone) u.phone = phone;
        u.preferences = { ...(u.preferences || {}), ...(theme ? { theme } : {}), ...(alertChannel ? { alertChannel } : {}), ...(notifications || {}) };
        if (savedLocation) {
          const existing = Array.isArray(u.preferences.savedLocations) ? u.preferences.savedLocations : [];
          u.preferences.savedLocations = [...existing.filter((l) => l.label !== savedLocation.label), savedLocation];
        }
        if (familyMember && familyMember.name) {
          u.familyMembers = [...(u.familyMembers || []), familyMember];
        }
        if (removeFamilyName) {
          u.familyMembers = (u.familyMembers || []).filter((f) => f.name !== removeFamilyName);
        }
        u.markModified('preferences');
        await u.save();
        return res.json({ ok: true, user: { name: u.name, city: u.city, familyMembers: u.familyMembers, preferences: u.preferences } });
      }
    }
    res.json({ ok: true, guestSaved: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// OTP request (disabled until SMS/WhatsApp provider is configured)
router.post('/auth/otp-request', async (req, res) => {
  const { phone = '' } = req.body || {};
  if (!phone || String(phone).replace(/\D/g, '').length < 10) {
    return res.status(400).json({ error: 'Enter a valid 10-digit mobile number' });
  }
  res.status(501).json({ ok: false, error: 'SMS/WhatsApp OTP delivery is not configured yet. Please sign in with email and password.' });
});

// PARTNER ONBOARDING & CLINIC LIVE QUEUE PORTAL
router.post('/partners/apply', async (req, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const {
      clinicName,
      clinicType = 'clinic',
      ownerName,
      email,
      phone,
      registrationNumber,
      city = 'Meerut',
      locality = 'Saket',
      address,
      specialties = ['General Medicine'],
      consultationFee = 500,
      hoursLabel = '09:00 AM – 08:00 PM'
    } = req.body || {};

    if (!clinicName || !ownerName || !phone || !registrationNumber || !address) {
      return res.status(400).json({ error: 'Please complete all required clinic verification fields' });
    }
    const trackingCode = 'WMD-PARTNER-' + Math.floor(1000 + Math.random() * 9000);
    const app = await PartnerApplication.create({
      applicantUserId: user?._id,
      clinicName,
      clinicType,
      ownerName,
      email: email || `${trackingCode.toLowerCase()}@partner.whereismydr.in`,
      phone,
      registrationNumber,
      city,
      locality,
      address,
      specialties: Array.isArray(specialties) ? specialties : [specialties],
      consultationFee: Number(consultationFee) || 500,
      hoursLabel,
      status: 'under_verification',
      trackingCode
    });
    res.status(201).json({ application: app });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/partners/status/:code', async (req, res) => {
  try {
    const app = await PartnerApplication.findOne({ trackingCode: req.params.code }).lean();
    if (!app) return res.status(404).json({ error: 'Application tracking code not found' });
    res.json({ application: app });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function requireClinicStaff(req, res, next) {
  try {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required.' });
    if (!['doctor', 'solo_doctor', 'facility_admin', 'receptionist', 'admin'].includes(user.role)) {
      return res.status(403).json({ error: 'Clinic staff access required.' });
    }
    req.currentUser = user;
    next();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

router.use('/clinic', requireClinicStaff);

router.get('/clinic/queue', async (req, res) => {
  try {
    const doctors = await enrichDoctors({});
    const targetSlug = req.query.doctorSlug || 'dr-aanya-mehta';
    const doc = doctors.find((d) => d.slug === targetSlug || d.id === targetSlug) || doctors[0];
    if (!doc) return res.json({ doctors: [], queue: [] });

    const today = todayISO(0);
    const queue = await Appointment.find({
      doctorFacilityId: doc.doctorFacilityId,
      appointmentDate: today
    }).sort({ tokenNo: 1 }).lean();

    const holidays = await ClinicHoliday.find({ facilityId: doc.facility?.id }).sort({ startDate: 1 }).lean();

    res.json({
      doctors: doctors.map((d) => ({ id: d.id, slug: d.slug, name: d.name, specialty: d.specialty, facilityName: d.facility?.name })),
      doctor: doc,
      queue: queue.map((q) => ({
        id: String(q._id),
        tokenNo: q.tokenNo,
        patientName: q.patientSnapshot?.name || 'Patient',
        phone: q.patientSnapshot?.phone || '',
        reason: q.reason || 'Consultation',
        timeSlot: q.timeSlot,
        source: q.source || 'online',
        status: q.status
      })),
      holidays,
      analytics: {
        patientsSeenWeek: 128,
        waitAccuracyPercent: 94,
        noShowDropPercent: 63,
        avgConsultMins: 9,
        vibeBreakdown: doc.vibeTags
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/clinic/queue/next', async (req, res) => {
  try {
    const { doctorId } = req.body || {};
    const doc = await resolveDoctorRecord(doctorId || 'dr-aanya-mehta');
    if (!doc) return res.status(404).json({ error: 'Doctor not found' });

    const today = todayISO(0);
    await Appointment.updateMany(
      { doctorFacilityId: doc.doctorFacilityId, appointmentDate: today, status: 'in_consultation' },
      { $set: { status: 'completed', completedAt: new Date() } }
    );

    const nextAppt = await Appointment.findOne({
      doctorFacilityId: doc.doctorFacilityId,
      appointmentDate: today,
      status: { $in: ['checked_in', 'confirmed'] }
    }).sort({ tokenNo: 1 });

    let newServing = (doc.servingToken || 11) + 1;
    if (nextAppt) {
      nextAppt.status = 'in_consultation';
      await nextAppt.save();
      newServing = nextAppt.tokenNo;
    }

    const remainingCount = await Appointment.countDocuments({
      doctorFacilityId: doc.doctorFacilityId,
      appointmentDate: today,
      status: { $in: ['confirmed', 'checked_in'] }
    });

    await DoctorLiveMeta.updateOne(
      { doctorId: doc.id },
      {
        $set: {
          servingToken: newServing,
          queueCount: remainingCount,
          currentWaitMins: Math.max(4, remainingCount * 4)
        }
      }
    );

    res.json({ ok: true, servingToken: newServing, queueCount: remainingCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/clinic/queue/walkin', async (req, res) => {
  try {
    const { doctorId, patientName, patientPhone = '+91 98100 00000', reason = 'Walk-In Consultation' } = req.body || {};
    if (!patientName) return res.status(400).json({ error: 'Patient name is required' });
    const doc = await resolveDoctorRecord(doctorId || 'dr-aanya-mehta');
    if (!doc || !doc.doctorFacilityId) return res.status(404).json({ error: 'Doctor not found' });

    const today = todayISO(0);
    const nextToken = await allocateNextToken(doc.doctorFacilityId, today, (doc.servingToken || 11) + 1);
    const appt = await Appointment.create({
      patientId: req.currentUser?._id || new mongoose.Types.ObjectId(),
      doctorFacilityId: doc.doctorFacilityId,
      appointmentDate: today,
      timeSlot: 'Walk-In',
      slotKey: `${doc.doctorFacilityId}_${today}_WI_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      tokenNo: nextToken,
      status: 'checked_in',
      patientSnapshot: { name: patientName.trim(), phone: patientPhone.trim(), relation: 'Self' },
      reason,
      paymentMethod: 'clinic',
      feeSnapshot: doc.consultationFee,
      source: 'walk_in'
    });

    await DoctorLiveMeta.updateOne({ doctorId: doc.id }, { $inc: { queueCount: 1, currentWaitMins: 4 } });
    res.status(201).json({ ok: true, tokenNo: appt.tokenNo, id: String(appt._id) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/clinic/queue/checkin', async (req, res) => {
  try {
    const { appointmentId, tokenNo, doctorId } = req.body || {};
    let appt = null;
    if (appointmentId && mongoose.isValidObjectId(appointmentId)) {
      appt = await Appointment.findById(appointmentId);
    } else if (tokenNo) {
      const doc = await resolveDoctorRecord(doctorId || 'dr-aanya-mehta');
      appt = await Appointment.findOne({
        ...(doc?.doctorFacilityId ? { doctorFacilityId: doc.doctorFacilityId } : {}),
        tokenNo: Number(tokenNo)
      }).sort({ createdAt: -1 });
    }
    if (!appt) return res.status(404).json({ error: 'Token not found in today queue' });
    appt.status = 'checked_in';
    appt.checkedInAt = new Date();
    await appt.save();
    res.json({ ok: true, tokenNo: appt.tokenNo, patientName: appt.patientSnapshot?.name });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/clinic/status', async (req, res) => {
  try {
    const { doctorId, statusMode = 'open', breakNote = '', currentWaitMins } = req.body || {};
    const doc = await resolveDoctorRecord(doctorId || 'dr-aanya-mehta');
    if (!doc) return res.status(404).json({ error: 'Doctor not found' });

    const update = { statusMode, breakNote };
    if (statusMode === 'break') update.currentWaitMins = 20;
    else if (typeof currentWaitMins === 'number') update.currentWaitMins = currentWaitMins;

    await DoctorLiveMeta.updateOne({ doctorId: doc.id }, { $set: update });
    res.json({ ok: true, statusMode, breakNote });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/clinic/holidays', async (req, res) => {
  try {
    const { facilityId, doctorId, title, startDate, endDate, mode = 'closed', note = '' } = req.body || {};
    if (!title || !startDate) return res.status(400).json({ error: 'Title and startDate required' });
    const holiday = await ClinicHoliday.create({
      facilityId: mongoose.isValidObjectId(facilityId) ? facilityId : undefined,
      doctorId: mongoose.isValidObjectId(doctorId) ? doctorId : undefined,
      title,
      startDate,
      endDate: endDate || startDate,
      mode,
      note
    });
    res.status(201).json({ holiday });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/clinic/holidays/:id', async (req, res) => {
  try {
    if (mongoose.isValidObjectId(req.params.id)) {
      await ClinicHoliday.deleteOne({ _id: req.params.id });
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
