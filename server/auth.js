const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { User, FacilityStaff, Facility, Doctor, DoctorFacility } = require('./models');
const { isHttpsRequest, isServerless } = require('./runtime');

function getJwtSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (isServerless()) {
    if (!globalThis.__wmdFallbackJwtSecret) {
      globalThis.__wmdFallbackJwtSecret = crypto.randomBytes(32).toString('hex');
    }
    return globalThis.__wmdFallbackJwtSecret;
  }
  throw new Error('Set JWT_SECRET before starting the server.');
}

function signIn(res, user, req) {
  const token = jwt.sign({ sub: user.id, role: user.role }, getJwtSecret(), { expiresIn: '7d' });
  const isHttps = isHttpsRequest(req);
  res.cookie('wimd_session', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

async function authenticate(req, res, next) {
  try {
    const token = req.cookies.wimd_session || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ message: 'Sign in required.' });
    const claims = jwt.verify(token, getJwtSecret());
    const user = await User.findById(claims.sub);
    if (!user || user.status !== 'active') return res.status(403).json({ message: 'This account is unavailable.' });
    req.user = user;
    next();
  } catch {
    res.status(401).json({ message: 'Sign in required.' });
  }
}

function allow(...roles) {
  return (req, res, next) => roles.includes(req.user.role)
    ? next()
    : res.status(403).json({ message: 'You do not have permission for this action.' });
}

async function facilityAccess(req, res, next) {
  try {
    const facilityId = req.params.facilityId || req.body.facilityId || req.query.facilityId;
    const link = await FacilityStaff.findOne({ userId: req.user.id, facilityId, status: 'active' });
    if (req.user.role === 'admin') return next();
    if (link) {
      req.facilityRole = link.role;
      return next();
    }
    if (req.user.role === 'solo_doctor') {
      const [facility, doctor] = await Promise.all([
        Facility.findById(facilityId).select('ownerUserId'),
        Doctor.findOne({ userId: req.user.id }).select('_id')
      ]);
      if (
        String(facility?.ownerUserId) === req.user.id ||
        (doctor && await DoctorFacility.exists({ doctorId: doctor.id, facilityId, status: 'active' }))
      ) {
        return next();
      }
    }
    res.status(403).json({ message: 'You do not have access to this facility.' });
  } catch (error) { next(error); }
}

module.exports = { getJwtSecret, signIn, authenticate, allow, facilityAccess };