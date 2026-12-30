const mongoose = require('mongoose');

const { Schema } = mongoose;

const UserSchema = new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, trim: true, lowercase: true, sparse: true, unique: true },
  phone: { type: String, trim: true, sparse: true, unique: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['patient', 'doctor', 'facility_admin', 'solo_doctor', 'receptionist', 'admin'], default: 'patient' },
  status: { type: String, enum: ['pending', 'active', 'suspended'], default: 'active' },
  city: String,
  pincode: { type: String, trim: true },
  gender: String,
  dateOfBirth: Date,
  familyMembers: [{ name: String, relation: String, age: Number, dateOfBirth: Date, gender: String, phone: String }],
  deletionRequestedAt: Date,
  preferences: { sms: { type: Boolean, default: true }, email: { type: Boolean, default: true }, liveToken: { type: Boolean, default: true }, scheduleChanges: { type: Boolean, default: true } }
}, { timestamps: true });

const FacilitySchema = new Schema({
  name: { type: String, required: true, trim: true },
  slug: { type: String, index: true },
  type: { type: String, enum: ['hospital', 'clinic'], required: true },
  address: { type: String, required: true },
  locality: String,
  city: { type: String, required: true, index: true },
  pincode: String,
  location: { type: { type: String, enum: ['Point'], default: 'Point' }, coordinates: { type: [Number], default: [0, 0] } },
  ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  phone: String,
  email: String,
  website: String,
  description: String,
  verified: { type: Boolean, default: false },
  status: { type: String, enum: ['pending', 'active', 'suspended'], default: 'pending', index: true },
  emergency24x7: { type: Boolean, default: false },
  ambulancePhone: String,
  insurance: [String],
  amenities: [String],
  photos: [String],
  hours: Schema.Types.Mixed,
  featured: { type: Boolean, default: false },
  verificationDocuments: [String]
}, { timestamps: true });
FacilitySchema.index({ location: '2dsphere' });

const DepartmentSchema = new Schema({
  facilityId: { type: Schema.Types.ObjectId, ref: 'Facility', required: true, index: true },
  name: { type: String, required: true, trim: true },
  floorOrWing: String,
  description: String,
  active: { type: Boolean, default: true }
}, { timestamps: true });
DepartmentSchema.index({ facilityId: 1, name: 1 }, { unique: true });

const DoctorSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  specialtyId: { type: Schema.Types.ObjectId, ref: 'Specialty' },
  specialty: String,
  licenseNumber: { type: String, trim: true, unique: true, sparse: true },
  issuingCouncil: String,
  degrees: [String],
  experienceYears: { type: Number, min: 0, default: 0 },
  bio: String,
  languages: [String],
  gender: String,
  photo: String,
  licenseDocument: String,
  verified: { type: Boolean, default: false, index: true },
  status: { type: String, enum: ['pending', 'active', 'suspended'], default: 'pending', index: true },
  ratingAverage: { type: Number, default: 0 },
  ratingCount: { type: Number, default: 0 }
}, { timestamps: true });

const DoctorFacilitySchema = new Schema({
  doctorId: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true, index: true },
  facilityId: { type: Schema.Types.ObjectId, ref: 'Facility', required: true, index: true },
  departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null },
  consultationFee: { type: Number, min: 0, default: 0 },
  roomNo: String,
  status: { type: String, enum: ['requested', 'invited', 'active', 'inactive', 'rejected'], default: 'active', index: true },
  weeklySchedule: [{ dayOfWeek: Number, startTime: String, endTime: String, slotDurationMins: { type: Number, default: 20 } }],
  maxPatientsPerSlot: { type: Number, default: 1 },
  invitedEmail: String,
  note: String
}, { timestamps: true });
DoctorFacilitySchema.index({ doctorId: 1, facilityId: 1 }, { unique: true });

const FacilityStaffSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  facilityId: { type: Schema.Types.ObjectId, ref: 'Facility', required: true },
  role: { type: String, enum: ['admin', 'receptionist'], required: true },
  status: { type: String, enum: ['active', 'invited', 'disabled'], default: 'active' }
}, { timestamps: true });
FacilityStaffSchema.index({ userId: 1, facilityId: 1 }, { unique: true });

const AppointmentSchema = new Schema({
  patientId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  doctorFacilityId: { type: Schema.Types.ObjectId, ref: 'DoctorFacility', required: true, index: true },
  appointmentDate: { type: String, required: true },
  timeSlot: { type: String, required: true },
  slotKey: { type: String, unique: true, sparse: true },
  tokenNo: { type: Number, required: true },
  status: { type: String, enum: ['confirmed', 'checked_in', 'in_consultation', 'completed', 'cancelled', 'no_show'], default: 'confirmed', index: true },
  patientSnapshot: { name: String, age: Number, gender: String, phone: String, relation: String },
  reason: String,
  paymentMethod: { type: String, enum: ['clinic', 'online'], default: 'clinic' },
  feeSnapshot: Number,
  source: { type: String, enum: ['online', 'walk_in'], default: 'online' },
  checkedInAt: Date,
  completedAt: Date
}, { timestamps: true });
AppointmentSchema.index({ doctorFacilityId: 1, appointmentDate: 1, tokenNo: 1 }, { unique: true });

const SlotHoldSchema = new Schema({
  key: { type: String, required: true, unique: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  doctorFacilityId: { type: Schema.Types.ObjectId, ref: 'DoctorFacility', required: true },
  appointmentDate: { type: String, required: true },
  timeSlot: { type: String, required: true },
  expiresAt: { type: Date, required: true, expires: 0 }
}, { timestamps: true });

const ReviewSchema = new Schema({
  patientId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  doctorId: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true, index: true },
  appointmentId: { type: Schema.Types.ObjectId, ref: 'Appointment', required: true, unique: true },
  rating: { type: Number, min: 1, max: 5, required: true },
  comment: { type: String, maxlength: 2000, default: '' },
  tags: [String],
  doctorReply: String,
  status: { type: String, enum: ['visible', 'flagged', 'hidden'], default: 'visible', index: true },
  reportReason: String
}, { timestamps: true });

const SpecialtySchema = new Schema({ name: { type: String, required: true }, slug: { type: String, required: true, unique: true }, summary: String, symptoms: [String], active: { type: Boolean, default: true } }, { timestamps: true });
const SymptomSchema = new Schema({ name: { type: String, required: true }, keywords: [String], specialtyId: { type: Schema.Types.ObjectId, ref: 'Specialty', required: true } }, { timestamps: true });
const CitySchema = new Schema({ name: { type: String, required: true }, state: String, localities: [String], active: { type: Boolean, default: true } }, { timestamps: true });
const LeaveSchema = new Schema({ doctorId: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true }, doctorFacilityId: { type: Schema.Types.ObjectId, ref: 'DoctorFacility', required: true }, from: Date, to: Date, reason: String }, { timestamps: true });
const CounterSchema = new Schema({ key: { type: String, required: true, unique: true }, value: { type: Number, default: 0 }, state: String }, { timestamps: true });

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
module.exports = {
  User: model('User', UserSchema), Facility: model('Facility', FacilitySchema), Department: model('Department', DepartmentSchema),
  Doctor: model('Doctor', DoctorSchema), DoctorFacility: model('DoctorFacility', DoctorFacilitySchema), FacilityStaff: model('FacilityStaff', FacilityStaffSchema),
  Appointment: model('Appointment', AppointmentSchema), SlotHold: model('SlotHold', SlotHoldSchema), Review: model('Review', ReviewSchema),
  Specialty: model('Specialty', SpecialtySchema), Symptom: model('Symptom', SymptomSchema), City: model('City', CitySchema), Leave: model('Leave', LeaveSchema), Counter: model('Counter', CounterSchema)
};