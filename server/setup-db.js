try { require('dotenv').config(); } catch {}

const mongoose = require('mongoose');
const { connectDb } = require('./db');
const models = require('./models');
const wmdModels = require('./wmd-models');
const { runWmdSeed } = require('./wmd-seed');

async function setupDatabase() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('[db:setup] ERROR: MONGODB_URI environment variable is not set.');
    console.error('Provide MONGODB_URI (e.g., mongodb+srv://... or mongodb://127.0.0.1:27017/whereismydoc) and retry.');
    process.exit(1);
  }

  const redacted = uri.replace(/\/\/([^:]+):([^@]+)@/, '//$1:***@');
  console.log(`[db:setup] Connecting to ${redacted}`);
  await connectDb();

  const allModels = [
    models.User,
    models.Facility,
    models.Department,
    models.Doctor,
    models.DoctorFacility,
    models.FacilityStaff,
    models.Appointment,
    models.SlotHold,
    models.Review,
    models.Specialty,
    models.Symptom,
    models.City,
    models.Leave,
    models.Counter,
    wmdModels.DoctorLiveMeta,
    wmdModels.FacilityLiveMeta,
    wmdModels.Pharmacy,
    wmdModels.HealthRecord,
    wmdModels.SavedItem,
    wmdModels.ReviewVibeMeta,
    wmdModels.PartnerApplication,
    wmdModels.ClinicHoliday,
    wmdModels.BookingExtension
  ];

  console.log('[db:setup] Syncing Mongoose indexes across all core and extended models...');
  for (const Model of allModels) {
    if (Model && typeof Model.syncIndexes === 'function') {
      await Model.syncIndexes();
    }
  }

  console.log('[db:setup] Running idempotent 29-page + RBAC seed...');
  await runWmdSeed({ skipConnect: true, skipDisconnect: true });
  if (mongoose.connection.readyState === 0) {
    await connectDb();
  }

  // Verify database state matches PDF specifications
  const clinics = await models.Facility.find({ type: 'clinic' }).select('_id name').lean();
  const strayClinicDepts = await models.Department.countDocuments({ facilityId: { $in: clinics.map((c) => c._id) } });
  if (strayClinicDepts > 0) {
    await models.Department.deleteMany({ facilityId: { $in: clinics.map((c) => c._id) } });
  }

  const summary = {
    users: await models.User.countDocuments(),
    facilities: await models.Facility.countDocuments(),
    departments_hospital_only: await models.Department.countDocuments(),
    stray_clinic_departments: await models.Department.countDocuments({ facilityId: { $in: clinics.map((c) => c._id) } }),
    doctors: await models.Doctor.countDocuments(),
    doctor_facilities: await models.DoctorFacility.countDocuments(),
    facility_staff: await models.FacilityStaff.countDocuments(),
    appointments: await models.Appointment.countDocuments(),
    counters: await models.Counter.countDocuments(),
    reviews: await models.Review.countDocuments(),
    review_vibe_meta: await wmdModels.ReviewVibeMeta.countDocuments(),
    specialties: await models.Specialty.countDocuments(),
    symptoms: await models.Symptom.countDocuments(),
    cities: await models.City.countDocuments(),
    pharmacies: await wmdModels.Pharmacy.countDocuments(),
    health_records: await wmdModels.HealthRecord.countDocuments(),
    saved_items: await wmdModels.SavedItem.countDocuments(),
    holidays: await wmdModels.ClinicHoliday.countDocuments(),
    partner_applications: await wmdModels.PartnerApplication.countDocuments()
  };

  console.log('[db:setup] Database verification summary:');
  console.table(summary);

  await mongoose.disconnect();
  console.log('[db:setup] Done cleanly.');
}

if (require.main === module) {
  setupDatabase().catch((err) => {
    console.error('[db:setup] Failed:', err);
    process.exit(1);
  });
}

module.exports = { setupDatabase };
