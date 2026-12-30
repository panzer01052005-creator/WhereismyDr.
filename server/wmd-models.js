const mongoose = require('mongoose');

const doctorLiveMetaSchema = new mongoose.Schema({
  doctorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Doctor', required: true, unique: true, index: true },
  doctorFacilityId: { type: mongoose.Schema.Types.ObjectId, ref: 'DoctorFacility', index: true },
  slug: { type: String, required: true, unique: true, index: true },
  specialtySlug: { type: String, required: true, index: true },
  tagline: { type: String, default: '' },
  vibeTags: [{
    label: { type: String, required: true },
    emoji: { type: String, default: '✨' },
    count: { type: Number, default: 0 },
    percent: { type: Number, default: 90 }
  }],
  telehealthAvailable: { type: Boolean, default: true, index: true },
  telehealthFee: { type: Number, default: 299 },
  followUpIncluded: { type: Boolean, default: true },
  nextVideoMins: { type: Number, default: 8 },
  avgWaitMins: { type: Number, default: 14 },
  currentWaitMins: { type: Number, default: 12, index: true },
  servingToken: { type: Number, default: 11 },
  queueCount: { type: Number, default: 3 },
  statusMode: { type: String, enum: ['open', 'break', 'full', 'closed'], default: 'open', index: true },
  breakNote: { type: String, default: '' },
  emergencyReady: { type: Boolean, default: false },
  distanceKm: { type: Number, default: 1.4 },
  etaMins: { type: Number, default: 6 },
  mapCoords: {
    x: { type: Number, default: 50 },
    y: { type: Number, default: 50 },
    lat: { type: Number, default: 28.9845 },
    lng: { type: Number, default: 77.7064 }
  },
  featured: { type: Boolean, default: false }
}, { timestamps: true });

const facilityLiveMetaSchema = new mongoose.Schema({
  facilityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Facility', required: true, unique: true, index: true },
  slug: { type: String, required: true, unique: true, index: true },
  category: { type: String, enum: ['clinic', 'hospital', 'diagnostic'], default: 'clinic', index: true },
  cleanlinessRating: { type: Number, default: 4.8 },
  labHomeCollection: { type: Boolean, default: false },
  parkingAvailable: { type: Boolean, default: true },
  wheelchairAccess: { type: Boolean, default: true },
  emergencyWaitMins: { type: Number, default: 5 },
  erBedsAvailable: { type: Number, default: 8 },
  doctorsOnDutyCount: { type: Number, default: 4 },
  distanceKm: { type: Number, default: 1.8 },
  etaMins: { type: Number, default: 8 },
  testsOffered: [{ type: String }],
  mapCoords: {
    x: { type: Number, default: 50 },
    y: { type: Number, default: 50 },
    lat: { type: Number, default: 28.9845 },
    lng: { type: Number, default: 77.7064 }
  }
}, { timestamps: true });

const pharmacySchema = new mongoose.Schema({
  name: { type: String, required: true },
  slug: { type: String, required: true, unique: true },
  address: { type: String, required: true },
  locality: { type: String, required: true },
  city: { type: String, default: 'Meerut' },
  phone: { type: String, required: true },
  open24x7: { type: Boolean, default: true, index: true },
  openNow: { type: Boolean, default: true, index: true },
  hoursLabel: { type: String, default: 'Open 24 Hours' },
  homeDelivery: { type: Boolean, default: true },
  deliveryMins: { type: Number, default: 20 },
  distanceKm: { type: Number, default: 0.9 },
  etaMins: { type: Number, default: 4 },
  rating: { type: Number, default: 4.8 },
  stockTags: [{ type: String }],
  mapCoords: {
    x: { type: Number, default: 45 },
    y: { type: Number, default: 42 },
    lat: { type: Number, default: 28.9845 },
    lng: { type: Number, default: 77.7064 }
  }
}, { timestamps: true });

const healthRecordSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  guestKey: { type: String, index: true },
  title: { type: String, required: true },
  category: { type: String, enum: ['prescription', 'lab_report', 'bill', 'other'], default: 'prescription', index: true },
  doctorName: { type: String, default: 'Dr. Aanya Mehta' },
  facilityName: { type: String, default: 'City Care Hospital' },
  recordDate: { type: String, required: true },
  fileUrl: { type: String, default: '' },
  fileType: { type: String, default: 'PDF' },
  notes: { type: String, default: '' },
  shareToken: { type: String, index: true },
  shareExpiresAt: { type: Date }
}, { timestamps: true });

const savedItemSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  guestKey: { type: String, index: true },
  doctorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Doctor', index: true },
  facilityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Facility', index: true },
  listName: { type: String, default: 'My Regulars' }
}, { timestamps: true });

const reviewVibeMetaSchema = new mongoose.Schema({
  reviewId: { type: mongoose.Schema.Types.ObjectId, ref: 'Review', index: true },
  appointmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Appointment', index: true },
  doctorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Doctor', required: true, index: true },
  waitAccuracy: { type: String, enum: ['shorter', 'exact', 'longer'], default: 'exact' },
  waitReportedMins: { type: Number, default: 12 },
  vibeTags: [{ type: String }],
  anonymous: { type: Boolean, default: false },
  reviewerName: { type: String, default: 'Verified Patient' }
}, { timestamps: true });

const partnerApplicationSchema = new mongoose.Schema({
  applicantUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  clinicName: { type: String, required: true },
  clinicType: { type: String, enum: ['clinic', 'hospital', 'diagnostic'], default: 'clinic' },
  ownerName: { type: String, required: true },
  email: { type: String, required: true },
  phone: { type: String, required: true },
  registrationNumber: { type: String, required: true },
  city: { type: String, default: 'Meerut' },
  locality: { type: String, default: '' },
  address: { type: String, required: true },
  specialties: [{ type: String }],
  consultationFee: { type: Number, default: 500 },
  hoursLabel: { type: String, default: '09:00 AM – 08:00 PM' },
  mapCoords: { x: Number, y: Number },
  status: { type: String, enum: ['submitted', 'under_verification', 'live'], default: 'under_verification' },
  trackingCode: { type: String, required: true, unique: true }
}, { timestamps: true });

const clinicHolidaySchema = new mongoose.Schema({
  facilityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Facility', index: true },
  doctorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Doctor', index: true },
  title: { type: String, required: true },
  startDate: { type: String, required: true },
  endDate: { type: String, required: true },
  mode: { type: String, enum: ['closed', 'reduced_hours', 'break'], default: 'closed' },
  note: { type: String, default: '' }
}, { timestamps: true });

const bookingExtensionSchema = new mongoose.Schema({
  appointmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Appointment', required: true, unique: true, index: true },
  guestKey: { type: String, index: true },
  visitMode: { type: String, enum: ['in_clinic', 'video', 'live_queue'], default: 'in_clinic' },
  notifyWhatsApp: { type: Boolean, default: true },
  notifyPush: { type: Boolean, default: true },
  notifySMS: { type: Boolean, default: false },
  pushedBackCount: { type: Number, default: 0 },
  reviewed: { type: Boolean, default: false },
  leaveInMins: { type: Number, default: 14 },
  videoRoomCode: { type: String, default: '' }
}, { timestamps: true });

module.exports = {
  DoctorLiveMeta: mongoose.models.DoctorLiveMeta || mongoose.model('DoctorLiveMeta', doctorLiveMetaSchema),
  FacilityLiveMeta: mongoose.models.FacilityLiveMeta || mongoose.model('FacilityLiveMeta', facilityLiveMetaSchema),
  Pharmacy: mongoose.models.Pharmacy || mongoose.model('Pharmacy', pharmacySchema),
  HealthRecord: mongoose.models.HealthRecord || mongoose.model('HealthRecord', healthRecordSchema),
  SavedItem: mongoose.models.SavedItem || mongoose.model('SavedItem', savedItemSchema),
  ReviewVibeMeta: mongoose.models.ReviewVibeMeta || mongoose.model('ReviewVibeMeta', reviewVibeMetaSchema),
  PartnerApplication: mongoose.models.PartnerApplication || mongoose.model('PartnerApplication', partnerApplicationSchema),
  ClinicHoliday: mongoose.models.ClinicHoliday || mongoose.model('ClinicHoliday', clinicHolidaySchema),
  BookingExtension: mongoose.models.BookingExtension || mongoose.model('BookingExtension', bookingExtensionSchema)
};
