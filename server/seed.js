require('dotenv').config();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { User, Facility, Department, Doctor, DoctorFacility, FacilityStaff, Specialty, Symptom, City } = require('./models');

if (process.env.NODE_ENV === 'production') throw new Error('The demo seed is disabled in production.');

async function upsertUser(email, name, role, password, extra = {}) {
  return User.findOneAndUpdate({ email }, { $set: { name, role, status: 'active', ...extra, passwordHash: await bcrypt.hash(password, 12) } }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true });
}

async function seed() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/whereismydoc');
  const passwords = {
    patient: process.env.DEMO_PATIENT_PASSWORD || 'Patient123!',
    provider: process.env.DEMO_PROVIDER_PASSWORD || 'Provider123!',
    admin: process.env.DEMO_ADMIN_PASSWORD || 'Admin123!'
  };
  const [patient, owner, otherDoctor, admin] = await Promise.all([
    upsertUser('patient@whereismydoc.test', 'Priya Sharma', 'patient', passwords.patient, { phone: '+919876543210', city: 'Meerut' }),
    upsertUser('doctor@whereismydoc.test', 'Dr. Aanya Mehta', 'solo_doctor', passwords.provider, { phone: '+919876543211', city: 'Meerut' }),
    upsertUser('rohan@whereismydoc.test', 'Dr. Rohan Kapoor', 'doctor', passwords.provider, { phone: '+919876543212', city: 'Meerut' }),
    upsertUser('admin@whereismydoc.test', 'Platform Admin', 'admin', passwords.admin)
  ]);
  const specialties = {};
  for (const [name, slug, summary, symptoms] of [
    ['Dermatology', 'dermatology', 'Skin, hair and nail care.', ['skin rash', 'acne', 'hair loss']],
    ['Cardiology', 'cardiology', 'Heart and cardiovascular care.', ['chest pain', 'palpitations']],
    ['Dentistry', 'dentistry', 'Dental and oral health.', ['toothache', 'wisdom tooth pain']],
    ['Orthopedics', 'orthopedics', 'Bones, joints and movement.', ['knee pain', 'back pain']],
    ['Pediatrics', 'pediatrics', 'Health care for children.', ['child fever', 'cough']]
  ]) {
    specialties[slug] = await Specialty.findOneAndUpdate({ slug }, { name, summary, symptoms, active: true }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true });
  }
  for (const [name, keywords, slug] of [
    ['Chest pain', ['chest pain', 'heart pain', 'palpitations'], 'cardiology'],
    ['Skin rash', ['skin rash', 'itchy skin', 'acne'], 'dermatology'],
    ['Knee pain', ['knee pain', 'joint pain'], 'orthopedics'],
    ['Toothache', ['toothache', 'wisdom tooth'], 'dentistry'],
    ['Child fever', ['child fever', 'baby fever'], 'pediatrics']
  ]) await Symptom.findOneAndUpdate({ name }, { name, keywords, specialtyId: specialties[slug].id }, { upsert: true, returnDocument: "after" });
  await City.findOneAndUpdate({ name: 'Meerut' }, { name: 'Meerut', state: 'Uttar Pradesh', localities: ['Civil Lines', 'Shastri Nagar', 'Begum Bridge'], active: true }, { upsert: true });

  const hospital = await Facility.findOneAndUpdate({ name: 'City Care Hospital', city: 'Meerut' }, {
    name: 'City Care Hospital', type: 'hospital', address: '12 Sector Road, Meerut', locality: 'Civil Lines', city: 'Meerut', pincode: '250001',
    ownerUserId: owner.id, phone: '+911212450000', status: 'active', verified: true, emergency24x7: true, ambulancePhone: '108',
    insurance: ['Star Health', 'HDFC ERGO'], amenities: ['Pharmacy', 'Lab', 'Parking', 'Wheelchair access'], featured: true,
    location: { type: 'Point', coordinates: [77.7064, 28.9845] }
  }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true });
  const clinic = await Facility.findOneAndUpdate({ name: 'Evening Care Clinic', city: 'Meerut' }, {
    name: 'Evening Care Clinic', type: 'clinic', address: '4 Shastri Nagar, Meerut', locality: 'Shastri Nagar', city: 'Meerut', pincode: '250004',
    ownerUserId: owner.id, phone: '+911212450111', status: 'active', verified: true, amenities: ['Parking', 'Wheelchair access'],
    location: { type: 'Point', coordinates: [77.7182, 28.9701] }
  }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true });
  const skin = await Department.findOneAndUpdate({ facilityId: hospital.id, name: 'Dermatology' }, { facilityId: hospital.id, name: 'Dermatology', floorOrWing: '2nd floor' }, { upsert: true, returnDocument: "after" });
  const heart = await Department.findOneAndUpdate({ facilityId: hospital.id, name: 'Cardiology' }, { facilityId: hospital.id, name: 'Cardiology', floorOrWing: '3rd floor' }, { upsert: true, returnDocument: "after" });
  const aanya = await Doctor.findOneAndUpdate({ userId: owner.id }, { userId: owner.id, specialtyId: specialties.dermatology.id, specialty: 'Dermatology', licenseNumber: 'UPMC-DEMO-1024', issuingCouncil: 'Uttar Pradesh Medical Council', degrees: ['MBBS', 'MD Dermatology'], experienceYears: 12, bio: 'Evidence-based care for skin, hair and nail concerns.', languages: ['English', 'Hindi'], verified: true, status: 'active', ratingAverage: 4.8, ratingCount: 126 }, { upsert: true, returnDocument: "after" });
  const rohan = await Doctor.findOneAndUpdate({ userId: otherDoctor.id }, { userId: otherDoctor.id, specialtyId: specialties.cardiology.id, specialty: 'Cardiology', licenseNumber: 'UPMC-DEMO-2048', issuingCouncil: 'Uttar Pradesh Medical Council', degrees: ['MBBS', 'DM Cardiology'], experienceYears: 15, bio: 'Preventive and interventional cardiovascular care.', languages: ['English', 'Hindi'], verified: true, status: 'active', ratingAverage: 4.7, ratingCount: 94 }, { upsert: true, returnDocument: "after" });
  const schedule = Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, startTime: '09:00', endTime: '14:00', slotDurationMins: 30 }));
  const evening = Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, startTime: '17:00', endTime: '20:00', slotDurationMins: 30 }));
  await Promise.all([
    DoctorFacility.findOneAndUpdate({ doctorId: aanya.id, facilityId: hospital.id }, { doctorId: aanya.id, facilityId: hospital.id, departmentId: skin.id, consultationFee: 700, roomNo: '204', status: 'active', weeklySchedule: schedule }, { upsert: true, returnDocument: "after" }),
    DoctorFacility.findOneAndUpdate({ doctorId: aanya.id, facilityId: clinic.id }, { doctorId: aanya.id, facilityId: clinic.id, consultationFee: 500, roomNo: '2', status: 'active', weeklySchedule: evening }, { upsert: true, returnDocument: "after" }),
    DoctorFacility.findOneAndUpdate({ doctorId: rohan.id, facilityId: hospital.id }, { doctorId: rohan.id, facilityId: hospital.id, departmentId: heart.id, consultationFee: 900, roomNo: '310', status: 'active', weeklySchedule: schedule }, { upsert: true, returnDocument: "after" }),
    FacilityStaff.findOneAndUpdate({ userId: owner.id, facilityId: hospital.id }, { userId: owner.id, facilityId: hospital.id, role: 'admin', status: 'active' }, { upsert: true, returnDocument: "after" }),
    FacilityStaff.findOneAndUpdate({ userId: owner.id, facilityId: clinic.id }, { userId: owner.id, facilityId: clinic.id, role: 'admin', status: 'active' }, { upsert: true, returnDocument: "after" })
  ]);
  console.log('Demo data is ready:');
  console.log(`Patient: patient@whereismydoc.test / ${passwords.patient}`);
  console.log(`Provider: doctor@whereismydoc.test / ${passwords.provider}`);
  console.log(`Admin: admin@whereismydoc.test / ${passwords.admin}`);
  console.log(`Seeded additional doctor: rohan@whereismydoc.test / ${passwords.provider}`);
  await mongoose.disconnect();
}

seed().catch(error => { console.error(error); process.exit(1); });