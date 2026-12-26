require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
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
  City
} = require('./models');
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

function todayISO(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}

const DEFAULT_SCHEDULE = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  startTime: '09:00',
  endTime: '21:00',
  slotDurationMins: 15
}));

async function runWmdSeed({ skipConnect = false, skipDisconnect = false } = {}) {
  if (!skipConnect) {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/whereismydoc');
  }

  // 1. Ensure comprehensive Cities
  const cityList = [
    { name: 'Meerut', state: 'Uttar Pradesh', localities: ['Saket', 'Shastri Nagar', 'Ganga Nagar', 'Pallavpuram', 'Abu Lane'], active: true },
    { name: 'Delhi NCR', state: 'Delhi', localities: ['Connaught Place', 'Hauz Khas', 'Greater Kailash', 'Vasant Kunj'], active: true },
    { name: 'Bengaluru', state: 'Karnataka', localities: ['Indiranagar', 'Koramangala', 'HSR Layout', 'Whitefield'], active: true },
    { name: 'Mumbai', state: 'Maharashtra', localities: ['Bandra West', 'Lower Parel', 'Andheri West', 'Powai'], active: true }
  ];
  for (const c of cityList) {
    await City.updateOne({ name: c.name }, { $set: c }, { upsert: true });
  }

  // 2. Ensure Specialties covering all 4 PDF categories
  const specDefs = [
    { slug: 'general-medicine', name: 'General Physician', summary: 'Fever, cold, infections, fatigue, BP & primary care', symptoms: ['Fever', 'Sore throat', 'Cough', 'Body ache', 'Weakness'], active: true },
    { slug: 'dermatology', name: 'Dermatologist', summary: 'Skin, hair fall, acne flare-ups, rashes & allergies', symptoms: ['Acne flare-up', 'Hair fall', 'Skin rash', 'Itching', 'Eczema'], active: true },
    { slug: 'mental-health', name: 'Psychiatrist & Therapist', summary: 'Anxiety, burnout, sleep issues, ADHD & stress therapy', symptoms: ['Anxiety', 'Burnout', 'Insomnia', 'Low mood', 'Panic attacks'], active: true },
    { slug: 'dental', name: 'Dentist', summary: 'Wisdom tooth pain, braces, cleanings & painless RCT', symptoms: ['Wisdom tooth pain', 'Toothache', 'Bleeding gums', 'Sensitivity'], active: true },
    { slug: 'ophthalmology', name: 'Eye Specialist', summary: 'Screen fatigue, blurry vision, dry eyes & specs check', symptoms: ['Blurry vision', 'Eye strain', 'Red eyes', 'Dry eyes'], active: true },
    { slug: 'gynecology', name: "Women's Health (OB-GYN)", summary: 'PCOS, cycle care, UTI relief & judgment-free consults', symptoms: ['Irregular periods', 'PCOS', 'Pelvic discomfort', 'UTI'], active: true },
    { slug: 'orthopedics', name: 'Orthopedic & Sports', summary: 'Backache, gym injuries, knee pain & posture recovery', symptoms: ['Knee pain', 'Lower back pain', 'Sprain', 'Neck stiffness'], active: true },
    { slug: 'ent', name: 'ENT Specialist', summary: 'Ear pain, sinus headache, tonsils & vertigo care', symptoms: ['Throbbing headache', 'Sinus pressure', 'Earache', 'Blocked nose'], active: true },
    { slug: 'cardiology', name: 'Cardiologist', summary: 'Palpitations, chest checkups, ECG & cholesterol care', symptoms: ['Palpitations', 'High BP', 'Shortness of breath', 'Chest tightness'], active: true },
    { slug: 'pediatrics', name: 'Pediatrician', summary: 'Child fever, growth checks, vaccines & allergy relief', symptoms: ['Child fever', 'Pediatric cough', 'Vaccination', 'Ear tugging'], active: true }
  ];

  await Specialty.updateMany({ slug: 'dentistry' }, { $set: { active: false } });
  const specialtyBySlug = {};
  for (const s of specDefs) {
    let doc = await Specialty.findOne({ $or: [{ slug: s.slug }, { name: s.name }] });
    if (!doc) {
      doc = await Specialty.create(s);
    } else {
      doc.slug = s.slug;
      doc.name = s.name;
      doc.summary = s.summary;
      doc.symptoms = s.symptoms;
      doc.active = true;
      await doc.save();
    }
    specialtyBySlug[s.slug] = doc;
  }

  // 3. Ensure Symptoms mapped to specialties
  const symptomDefs = [
    { name: 'Acne, Skin & Hair Fall', keywords: ['acne', 'pimple', 'rash', 'hair fall', 'skin', 'eczema', 'flare-up'], spec: 'dermatology' },
    { name: 'Fever, Cold & Sore Throat', keywords: ['fever', 'cold', 'flu', 'cough', 'sore throat', 'viral', 'chills'], spec: 'general-medicine' },
    { name: 'Anxiety, Burnout & Sleep', keywords: ['anxiety', 'stress', 'burnout', 'sleep', 'insomnia', 'therapy', 'mental'], spec: 'mental-health' },
    { name: 'Wisdom Tooth & Gum Pain', keywords: ['tooth', 'wisdom tooth', 'dental', 'cavity', 'gums', 'jaw'], spec: 'dental' },
    { name: 'Blurry Vision & Eye Strain', keywords: ['eye', 'vision', 'blurry', 'screen strain', 'dry eyes', 'redness'], spec: 'ophthalmology' },
    { name: 'PCOS & Cycle Care', keywords: ['periods', 'pcos', 'cramps', 'uti', 'gynecology', 'women'], spec: 'gynecology' },
    { name: 'Knee, Back & Gym Injury', keywords: ['knee', 'back pain', 'ankle', 'sprain', 'shoulder', 'ortho', 'joint'], spec: 'orthopedics' },
    { name: 'Throbbing Headache & Sinus', keywords: ['headache', 'migraine', 'sinus', 'ear pain', 'vertigo', 'ent'], spec: 'ent' },
    { name: 'Palpitations & Blood Pressure', keywords: ['chest', 'heart', 'bp', 'palpitations', 'breathless'], spec: 'cardiology' },
    { name: 'Child Fever & Vaccines', keywords: ['baby', 'child', 'pediatric', 'vaccine', 'kid fever'], spec: 'pediatrics' }
  ];
  for (const sym of symptomDefs) {
    const specDoc = specialtyBySlug[sym.spec];
    await Symptom.updateOne(
      { name: sym.name },
      { $set: { name: sym.name, keywords: sym.keywords, specialtyId: specDoc._id } },
      { upsert: true }
    );
  }

  // 4. Demo patient, admin & provider owners
  let patientUser = await User.findOne({ email: 'patient@whereismydoc.test' });
  if (!patientUser) {
    patientUser = await User.create({
      name: 'Priya Sharma',
      email: 'patient@whereismydoc.test',
      phone: '+91 98110 12345',
      passwordHash: await bcrypt.hash(process.env.DEMO_PATIENT_PASSWORD || 'Patient123!', 10),
      role: 'patient',
      status: 'active',
      city: 'Meerut'
    });
  }
  if (!(await User.exists({ email: 'admin@whereismydoc.test' }))) {
    await User.create({
      name: 'Platform Admin',
      email: 'admin@whereismydoc.test',
      passwordHash: await bcrypt.hash(process.env.DEMO_ADMIN_PASSWORD || 'Admin123!', 10),
      role: 'admin',
      status: 'active'
    });
  }
  const providerPass = await bcrypt.hash(process.env.DEMO_PROVIDER_PASSWORD || 'Provider123!', 10);

  async function ensureDoctorUser(name, email, phone) {
    let u = await User.findOne({ email });
    if (!u) {
      u = await User.create({
        name,
        email,
        phone,
        passwordHash: providerPass,
        role: 'doctor',
        status: 'active',
        city: 'Meerut'
      });
    }
    return u;
  }

  // 5. Enrich or create core Facilities
  const ownerId = patientUser._id;
  async function upsertFacility(filter, data) {
    let fac = await Facility.findOne(filter);
    if (!fac) {
      fac = await Facility.create({ ownerUserId: ownerId, ...data });
    } else {
      Object.assign(fac, data);
      await fac.save();
    }
    return fac;
  }

  const cityHospital = await upsertFacility({ name: /City Care/i }, {
    name: 'City Care Hospital',
    type: 'hospital',
    address: '12 Sector Road, Saket, Meerut',
    locality: 'Saket',
    city: 'Meerut',
    pincode: '250001',
    location: { type: 'Point', coordinates: [77.7064, 28.9845] },
    phone: '+91 121 245 0000',
    email: 'desk@citycarehospital.in',
    description: '24/7 multispecialty hospital with trauma triage, diagnostics, and specialist outpatient wings.',
    verified: true,
    status: 'active',
    emergency24x7: true,
    ambulancePhone: '+91 121 264 0108',
    amenities: ['24/7 ER & Trauma', 'On-Site Pharmacy', 'ECG & Digital X-Ray', 'UPI / Card Accepted', 'Wheelchair Ramp', 'Valet Parking'],
    insurance: ['Star Health', 'HDFC Ergo', 'ICICI Lombard', 'Niva Bupa', 'CGHS / Ayushman'],
    photos: ['/assets/images/hospital-exterior.jpg', '/assets/images/clinic-lobby.jpg', '/assets/images/clinic-exam-room.jpg'],
    featured: true
  });

  const eveningClinic = await upsertFacility({ name: /Evening Care/i }, {
    name: 'Evening Care Clinic',
    type: 'clinic',
    address: '4 Shastri Nagar, Meerut',
    locality: 'Shastri Nagar',
    city: 'Meerut',
    pincode: '250004',
    location: { type: 'Point', coordinates: [77.7182, 28.9701] },
    phone: '+91 121 245 0111',
    email: 'care@eveningclinic.in',
    description: 'Friendly evening outpatient clinic open late with fast walk-in queues and digital prescriptions.',
    verified: true,
    status: 'active',
    amenities: ['Evening Walk-In Queue', 'Free Wi-Fi', 'UPI / Card Accepted', 'Digital Rx', 'Air-Conditioned Lounge'],
    insurance: ['Star Health', 'HDFC Ergo', 'Cashless UPI'],
    photos: ['/assets/images/clinic-lobby.jpg', '/assets/images/clinic-exam-room.jpg', '/assets/images/hospital-exterior.jpg'],
    featured: true
  });

  const pulseUrgentClinic = await upsertFacility({ name: 'PulsePoint Urgent & Wellness Clinic' }, {
    name: 'PulsePoint Urgent & Wellness Clinic',
    type: 'clinic',
    address: 'Plot 14, Circular Road, Saket, Meerut',
    locality: 'Saket',
    city: 'Meerut',
    pincode: '250001',
    location: { type: 'Point', coordinates: [77.7115, 28.9912] },
    phone: '+91 98114 22019',
    email: 'desk@pulsepointclinic.in',
    website: 'https://whereismydr.in',
    description: 'Zero-chaos modern outpatient clinic designed for quick skin, ortho, dental, and urgent fever visits with transparent waiting times.',
    verified: true,
    status: 'active',
    emergency24x7: true,
    ambulancePhone: '+91 98114 22000',
    insurance: ['Star Health', 'Niva Bupa', 'Acko Health', 'HDFC Ergo'],
    amenities: ['Late Night till 11:30 PM', 'Live Queue Screen', 'Female Doctor Lounge', 'Wheelchair Friendly', 'Two-Wheeler & Car Parking'],
    photos: ['/assets/images/clinic-exam-room.jpg', '/assets/images/clinic-lobby.jpg', '/assets/images/lab-diagnostic.jpg'],
    featured: true
  });

  const medvaultLab = await upsertFacility({ name: 'MedVault Precision Diagnostics & Lab' }, {
    name: 'MedVault Precision Diagnostics & Lab',
    type: 'clinic',
    address: 'B-22, Sector 3, Shastri Nagar, Meerut',
    locality: 'Shastri Nagar',
    city: 'Meerut',
    pincode: '250004',
    location: { type: 'Point', coordinates: [77.7218, 28.9721] },
    phone: '+91 98115 33090',
    email: 'reports@medvaultlabs.in',
    website: 'https://whereismydr.in',
    description: 'NABL-grade digital pathology, 3T MRI, low-dose X-ray & 30-min home sample collection synced directly to your WhereismyDr. Vault.',
    verified: true,
    status: 'active',
    emergency24x7: false,
    insurance: ['Star Health', 'Care Health', 'Corporate Cashless'],
    amenities: ['Home Sample Collection', 'Same-Day Vault Reports', '3T MRI & Ultrasound', 'Sterile Pods', 'Dedicated Parking'],
    photos: ['/assets/images/lab-diagnostic.jpg', '/assets/images/clinic-lobby.jpg'],
    featured: true
  });

  const metroHospital = await upsertFacility({ name: 'Metro Trauma & Heart Hospital' }, {
    name: 'Metro Trauma & Heart Hospital',
    type: 'hospital',
    address: 'NH-58 Bypass Junction, Ganga Nagar, Meerut',
    locality: 'Ganga Nagar',
    city: 'Meerut',
    pincode: '250001',
    location: { type: 'Point', coordinates: [77.7420, 28.9990] },
    phone: '+91 121 404 9111',
    email: 'er@metroheart.in',
    website: 'https://whereismydr.in',
    description: '24/7 Level-1 emergency, cardiac cath lab, pediatric ICU, and rapid triage desk with live ER wait visibility.',
    verified: true,
    status: 'active',
    emergency24x7: true,
    ambulancePhone: '+91 121 404 9108',
    insurance: ['All Major Insurers', 'Star Health', 'HDFC Ergo', 'ICICI Lombard', 'TPA Desk 24x7'],
    amenities: ['24/7 Trauma ER', 'Cardiac Cath Lab', 'ALS Ambulance Dispatch', 'On-Site 24/7 Pharmacy', 'Wheelchair & Lift'],
    photos: ['/assets/images/hospital-exterior.jpg', '/assets/images/lab-diagnostic.jpg', '/assets/images/clinic-lobby.jpg'],
    featured: true
  });

  const facilityMetas = [
    {
      facility: cityHospital,
      slug: 'city-care-hospital',
      category: 'hospital',
      cleanlinessRating: 4.9,
      labHomeCollection: true,
      parkingAvailable: true,
      wheelchairAccess: true,
      emergencyWaitMins: 4,
      erBedsAvailable: 11,
      doctorsOnDutyCount: 8,
      distanceKm: 1.4,
      etaMins: 6,
      testsOffered: ['24/7 Trauma Triage', 'Digital X-Ray', 'ECG', 'Full Blood Panel'],
      mapCoords: { x: 42, y: 38, lat: 28.9845, lng: 77.7064 }
    },
    {
      facility: eveningClinic,
      slug: 'evening-care-clinic',
      category: 'clinic',
      cleanlinessRating: 4.8,
      labHomeCollection: false,
      parkingAvailable: true,
      wheelchairAccess: true,
      emergencyWaitMins: 8,
      erBedsAvailable: 0,
      doctorsOnDutyCount: 4,
      distanceKm: 1.1,
      etaMins: 5,
      testsOffered: ['Rapid Strep & Dengue', 'Blood Sugar', 'Nebulization'],
      mapCoords: { x: 58, y: 46, lat: 28.9862, lng: 77.7102 }
    },
    {
      facility: pulseUrgentClinic,
      slug: 'pulsepoint-urgent-clinic',
      category: 'clinic',
      cleanlinessRating: 4.9,
      labHomeCollection: true,
      parkingAvailable: true,
      wheelchairAccess: true,
      emergencyWaitMins: 6,
      erBedsAvailable: 3,
      doctorsOnDutyCount: 5,
      distanceKm: 0.8,
      etaMins: 4,
      testsOffered: ['Walk-In Stitches & Dressing', 'ECG', 'Allergy Patch', 'Dental X-Ray'],
      mapCoords: { x: 34, y: 55, lat: 28.9912, lng: 77.7115 }
    },
    {
      facility: medvaultLab,
      slug: 'medvault-diagnostics',
      category: 'diagnostic',
      cleanlinessRating: 4.9,
      labHomeCollection: true,
      parkingAvailable: true,
      wheelchairAccess: true,
      emergencyWaitMins: 0,
      erBedsAvailable: 0,
      doctorsOnDutyCount: 3,
      distanceKm: 2.1,
      etaMins: 9,
      testsOffered: ['Full Body Checkup (72 tests)', 'Thyroid + Vitamin D + B12', '3T MRI Scan', 'Ultrasound', 'RT-PCR & Dengue Panel'],
      mapCoords: { x: 68, y: 63, lat: 28.9721, lng: 77.7218 }
    },
    {
      facility: metroHospital,
      slug: 'metro-trauma-hospital',
      category: 'hospital',
      cleanlinessRating: 4.7,
      labHomeCollection: true,
      parkingAvailable: true,
      wheelchairAccess: true,
      emergencyWaitMins: 3,
      erBedsAvailable: 14,
      doctorsOnDutyCount: 12,
      distanceKm: 3.4,
      etaMins: 11,
      testsOffered: ['24/7 Cardiac Cath Lab', 'Trauma CT Scan', 'Pediatric Emergency', 'ICU Support'],
      mapCoords: { x: 75, y: 27, lat: 28.9990, lng: 77.7420 }
    }
  ];

  for (const fm of facilityMetas) {
    if (!fm.facility) continue;
    await FacilityLiveMeta.updateOne(
      { facilityId: fm.facility._id },
      { $set: { ...fm, facilityId: fm.facility._id } },
      { upsert: true }
    );
  }

  // Ensure default Departments exist
  async function ensureDept(facilityId, name) {
    let dept = await Department.findOne({ facilityId, name });
    if (!dept) dept = await Department.create({ facilityId, name });
    return dept;
  }

  // 6. Seed/Enrich 8 Verified Doctors across Specialties
  const doctorSeeds = [
    {
      email: 'doctor@whereismydoc.test',
      name: 'Dr. Aanya Mehta',
      phone: '+91 98110 10001',
      specialtySlug: 'dermatology',
      specialty: 'Dermatologist',
      degrees: ['MBBS', 'MD Dermatology (AIIMS)'],
      experienceYears: 9,
      gender: 'female',
      photo: '/assets/images/dr-aanya-mehta.jpg',
      languages: ['English', 'Hindi'],
      bio: 'Evidence-first skin & hair specialist trusted by students and young professionals for clear routines with zero unnecessary procedures.',
      licenseNumber: 'MCI-DL-48219',
      issuingCouncil: 'Delhi Medical Council',
      facility: cityHospital,
      deptName: 'Dermatology & Skin Aesthetics',
      fee: 500,
      roomNo: 'Suite 204',
      ratingAverage: 4.9,
      ratingCount: 184,
      meta: {
        slug: 'dr-aanya-mehta',
        specialtySlug: 'dermatology',
        tagline: 'Acne, hair fall & barrier repair with realistic routines',
        telehealthAvailable: true,
        telehealthFee: 299,
        followUpIncluded: true,
        nextVideoMins: 7,
        avgWaitMins: 10,
        currentWaitMins: 9,
        servingToken: 11,
        queueCount: 2,
        statusMode: 'open',
        emergencyReady: false,
        distanceKm: 1.4,
        etaMins: 6,
        mapCoords: { x: 42, y: 38, lat: 28.9845, lng: 77.7064 },
        featured: true,
        vibeTags: [
          { label: 'Explains Clearly', emoji: '✨', count: 162, percent: 94 },
          { label: 'No Pushy Upsells', emoji: '🫶', count: 149, percent: 91 },
          { label: 'On-Time', emoji: '⏱️', count: 138, percent: 89 },
          { label: 'Judgment-Free', emoji: '🧠', count: 131, percent: 95 }
        ]
      }
    },
    {
      email: 'rohan@whereismydoc.test',
      name: 'Dr. Rohan Kapoor',
      phone: '+91 98110 10002',
      specialtySlug: 'general-medicine',
      specialty: 'General Physician',
      degrees: ['MBBS', 'MD Internal Medicine'],
      experienceYears: 11,
      gender: 'male',
      photo: '/assets/images/dr-rohan-kapoor.jpg',
      languages: ['English', 'Hindi', 'Punjabi'],
      bio: 'Quick, empathetic diagnosis for seasonal fevers, viral infections, fatigue, stomach bugs, and lifestyle health checks.',
      licenseNumber: 'MCI-UP-55104',
      issuingCouncil: 'UP Medical Council',
      facility: eveningClinic,
      deptName: 'General Medicine & Walk-In',
      fee: 400,
      roomNo: 'Room 102',
      ratingAverage: 4.8,
      ratingCount: 242,
      meta: {
        slug: 'dr-rohan-kapoor',
        specialtySlug: 'general-medicine',
        tagline: 'Fast evening walk-in triage & clear viral fever recovery plans',
        telehealthAvailable: true,
        telehealthFee: 249,
        followUpIncluded: true,
        nextVideoMins: 5,
        avgWaitMins: 14,
        currentWaitMins: 12,
        servingToken: 16,
        queueCount: 3,
        statusMode: 'open',
        emergencyReady: true,
        distanceKm: 1.1,
        etaMins: 5,
        mapCoords: { x: 58, y: 46, lat: 28.9862, lng: 77.7102 },
        featured: true,
        vibeTags: [
          { label: 'Explains Clearly', emoji: '✨', count: 210, percent: 93 },
          { label: 'Fair Fees', emoji: '💸', count: 196, percent: 92 },
          { label: 'On-Time', emoji: '⏱️', count: 185, percent: 88 },
          { label: 'Clean Clinic', emoji: '🧼', count: 174, percent: 90 }
        ]
      }
    },
    {
      email: 'kavya@whereismydoc.test',
      name: 'Dr. Kavya Nair',
      phone: '+91 98110 10003',
      specialtySlug: 'mental-health',
      specialty: 'Psychiatrist & Therapist',
      degrees: ['MBBS', 'MD Psychiatry (NIMHANS)'],
      experienceYears: 8,
      gender: 'female',
      photo: '/assets/images/dr-kavya-nair.jpg',
      languages: ['English', 'Hindi', 'Malayalam'],
      bio: 'Judgment-free mental health & therapy sessions for burnout, anxiety, sleep struggles, ADHD assessment, and college/work stress.',
      licenseNumber: 'MCI-KA-77213',
      issuingCouncil: 'Karnataka Medical Council',
      facility: pulseUrgentClinic,
      deptName: 'Mind & Lifestyle Lounge',
      fee: 650,
      roomNo: 'Quiet Suite 3',
      ratingAverage: 4.9,
      ratingCount: 158,
      meta: {
        slug: 'dr-kavya-nair',
        specialtySlug: 'mental-health',
        tagline: 'Unhurried 30-min safe conversations & structured sleep recovery',
        telehealthAvailable: true,
        telehealthFee: 299,
        followUpIncluded: true,
        nextVideoMins: 6,
        avgWaitMins: 8,
        currentWaitMins: 6,
        servingToken: 5,
        queueCount: 1,
        statusMode: 'open',
        emergencyReady: false,
        distanceKm: 0.8,
        etaMins: 4,
        mapCoords: { x: 34, y: 55, lat: 28.9912, lng: 77.7115 },
        featured: true,
        vibeTags: [
          { label: 'Judgment-Free', emoji: '🧠', count: 152, percent: 98 },
          { label: 'Explains Clearly', emoji: '✨', count: 141, percent: 94 },
          { label: 'On-Time', emoji: '⏱️', count: 136, percent: 92 },
          { label: 'No Pushy Upsells', emoji: '🫶', count: 129, percent: 95 }
        ]
      }
    },
    {
      email: 'arjun@whereismydoc.test',
      name: 'Dr. Arjun Verma',
      phone: '+91 98110 10004',
      specialtySlug: 'dental',
      specialty: 'Dentist',
      degrees: ['BDS', 'MDS Endodontics'],
      experienceYears: 7,
      gender: 'male',
      photo: '/assets/images/dr-arjun-verma.jpg',
      languages: ['English', 'Hindi'],
      bio: 'Gentle, transparent dental care: wisdom tooth extractions, painless single-sitting RCT, cleanings & clear aligner consults.',
      licenseNumber: 'DCI-UP-31892',
      issuingCouncil: 'UP Dental Council',
      facility: pulseUrgentClinic,
      deptName: 'Dental Studio',
      fee: 450,
      roomNo: 'Dental Bay B',
      ratingAverage: 4.8,
      ratingCount: 129,
      meta: {
        slug: 'dr-arjun-verma',
        specialtySlug: 'dental',
        tagline: 'Upfront dental pricing before any X-ray or procedure begins',
        telehealthAvailable: true,
        telehealthFee: 199,
        followUpIncluded: true,
        nextVideoMins: 12,
        avgWaitMins: 15,
        currentWaitMins: 14,
        servingToken: 8,
        queueCount: 2,
        statusMode: 'open',
        emergencyReady: true,
        distanceKm: 0.8,
        etaMins: 4,
        mapCoords: { x: 36, y: 52, lat: 28.9910, lng: 77.7118 },
        featured: true,
        vibeTags: [
          { label: 'No Pushy Upsells', emoji: '🫶', count: 118, percent: 96 },
          { label: 'Clean Clinic', emoji: '🧼', count: 114, percent: 94 },
          { label: 'Fair Fees', emoji: '💸', count: 109, percent: 91 },
          { label: 'Explains Clearly', emoji: '✨', count: 103, percent: 89 }
        ]
      }
    },
    {
      email: 'meera@whereismydoc.test',
      name: 'Dr. Meera Iyer',
      phone: '+91 98110 10005',
      specialtySlug: 'gynecology',
      specialty: "Women's Health (OB-GYN)",
      degrees: ['MBBS', 'MS OB-GYN'],
      experienceYears: 14,
      gender: 'female',
      photo: '/assets/images/dr-meera-iyer.jpg',
      languages: ['English', 'Hindi', 'Tamil'],
      bio: 'Warm, judgment-free women’s healthcare specializing in PCOS management, menstrual comfort, preventive screenings & UTI relief.',
      licenseNumber: 'MCI-TN-22901',
      issuingCouncil: 'Medical Council of India',
      facility: cityHospital,
      deptName: "Women's Wellness Center",
      fee: 600,
      roomNo: 'Wing B-301',
      ratingAverage: 4.9,
      ratingCount: 215,
      meta: {
        slug: 'dr-meera-iyer',
        specialtySlug: 'gynecology',
        tagline: 'PCOS & cycle clarity with zero stigma and thorough listening',
        telehealthAvailable: true,
        telehealthFee: 299,
        followUpIncluded: true,
        nextVideoMins: 10,
        avgWaitMins: 20,
        currentWaitMins: 18,
        servingToken: 14,
        queueCount: 4,
        statusMode: 'open',
        emergencyReady: false,
        distanceKm: 1.4,
        etaMins: 6,
        mapCoords: { x: 44, y: 40, lat: 28.9849, lng: 77.7069 },
        featured: true,
        vibeTags: [
          { label: 'Judgment-Free', emoji: '🧠', count: 207, percent: 97 },
          { label: 'Explains Clearly', emoji: '✨', count: 194, percent: 94 },
          { label: 'Clean Clinic', emoji: '🧼', count: 181, percent: 92 },
          { label: 'No Pushy Upsells', emoji: '🫶', count: 173, percent: 90 }
        ]
      }
    },
    {
      email: 'kabir@whereismydoc.test',
      name: 'Dr. Kabir Sethi',
      phone: '+91 98110 10006',
      specialtySlug: 'orthopedics',
      specialty: 'Orthopedic & Sports',
      degrees: ['MBBS', 'MS Orthopedics', 'Sports Med Fellow'],
      experienceYears: 10,
      gender: 'male',
      photo: '/assets/images/dr-kabir-sethi.jpg',
      languages: ['English', 'Hindi'],
      bio: 'Sports injuries, runners knee, tech-neck & physiotherapy-first spine recovery — helping you move pain-free without unnecessary surgery.',
      licenseNumber: 'MCI-DL-64902',
      issuingCouncil: 'Delhi Medical Council',
      facility: pulseUrgentClinic,
      deptName: 'Ortho & Sports Rehab',
      fee: 550,
      roomNo: 'Ortho Suite 2',
      ratingAverage: 4.8,
      ratingCount: 112,
      meta: {
        slug: 'dr-kabir-sethi',
        specialtySlug: 'orthopedics',
        tagline: 'Rehab-first sports & posture recovery plans with guided exercises',
        telehealthAvailable: true,
        telehealthFee: 279,
        followUpIncluded: true,
        nextVideoMins: 9,
        avgWaitMins: 12,
        currentWaitMins: 11,
        servingToken: 7,
        queueCount: 2,
        statusMode: 'open',
        emergencyReady: true,
        distanceKm: 0.8,
        etaMins: 4,
        mapCoords: { x: 32, y: 58, lat: 28.9916, lng: 77.7112 },
        featured: true,
        vibeTags: [
          { label: 'Explains Clearly', emoji: '✨', count: 104, percent: 94 },
          { label: 'On-Time', emoji: '⏱️', count: 98, percent: 90 },
          { label: 'No Pushy Upsells', emoji: '🫶', count: 92, percent: 89 },
          { label: 'Fair Fees', emoji: '💸', count: 88, percent: 87 }
        ]
      }
    },
    {
      email: 'tanya@whereismydoc.test',
      name: 'Dr. Tanya Malhotra',
      phone: '+91 98110 10007',
      specialtySlug: 'ophthalmology',
      specialty: 'Eye Specialist',
      degrees: ['MBBS', 'MS Ophthalmology'],
      experienceYears: 6,
      gender: 'female',
      photo: '/assets/images/dr-tanya-malhotra.jpg',
      languages: ['English', 'Hindi'],
      bio: 'Digital eye strain, contact lens fitting, dry-eye therapy & accurate power checks tailored for creators and coders.',
      licenseNumber: 'MCI-UP-88211',
      issuingCouncil: 'UP Medical Council',
      facility: eveningClinic,
      deptName: 'Vision & Eye Care',
      fee: 450,
      roomNo: 'Optics Bay 1',
      ratingAverage: 4.9,
      ratingCount: 94,
      meta: {
        slug: 'dr-tanya-malhotra',
        specialtySlug: 'ophthalmology',
        tagline: 'Quick 10-min vision & digital dry-eye tuneups until 9 PM',
        telehealthAvailable: true,
        telehealthFee: 249,
        followUpIncluded: true,
        nextVideoMins: 4,
        avgWaitMins: 9,
        currentWaitMins: 8,
        servingToken: 9,
        queueCount: 1,
        statusMode: 'open',
        emergencyReady: false,
        distanceKm: 1.1,
        etaMins: 5,
        mapCoords: { x: 60, y: 49, lat: 28.9865, lng: 77.7109 },
        featured: false,
        vibeTags: [
          { label: 'On-Time', emoji: '⏱️', count: 89, percent: 95 },
          { label: 'Clean Clinic', emoji: '🧼', count: 86, percent: 94 },
          { label: 'Fair Fees', emoji: '💸', count: 82, percent: 91 },
          { label: 'Explains Clearly', emoji: '✨', count: 80, percent: 92 }
        ]
      }
    },
    {
      email: 'dev@whereismydoc.test',
      name: 'Dr. Dev Sharma',
      phone: '+91 98110 10008',
      specialtySlug: 'ent',
      specialty: 'ENT Specialist',
      degrees: ['MBBS', 'MS ENT & Head-Neck'],
      experienceYears: 13,
      gender: 'male',
      photo: '/assets/images/dr-rohan-kapoor.jpg',
      languages: ['English', 'Hindi'],
      bio: 'Sinus migraine, blocked ear, tonsils, voice fatigue & allergy specialist with gentle endoscopic checkups.',
      licenseNumber: 'MCI-UP-40188',
      issuingCouncil: 'UP Medical Council',
      facility: metroHospital,
      deptName: 'ENT & Head-Neck',
      fee: 500,
      roomNo: 'ENT Suite 105',
      ratingAverage: 4.7,
      ratingCount: 141,
      meta: {
        slug: 'dr-dev-sharma',
        specialtySlug: 'ent',
        tagline: 'Sinus headaches, blocked ears & sore throat relief without heavy antibiotics',
        telehealthAvailable: true,
        telehealthFee: 299,
        followUpIncluded: true,
        nextVideoMins: 15,
        avgWaitMins: 24,
        currentWaitMins: 22,
        servingToken: 19,
        queueCount: 5,
        statusMode: 'open',
        emergencyReady: true,
        distanceKm: 3.4,
        etaMins: 11,
        mapCoords: { x: 74, y: 29, lat: 28.9985, lng: 77.7412 },
        featured: false,
        vibeTags: [
          { label: 'Explains Clearly', emoji: '✨', count: 126, percent: 90 },
          { label: 'Clean Clinic', emoji: '🧼', count: 119, percent: 89 },
          { label: 'Fair Fees', emoji: '💸', count: 112, percent: 86 }
        ]
      }
    },
    {
      email: 'vikram@whereismydoc.test',
      name: 'Dr. Vikram Rao',
      phone: '+91 98110 10009',
      specialtySlug: 'cardiology',
      specialty: 'Cardiologist',
      degrees: ['MBBS', 'MD', 'DM Cardiology'],
      experienceYears: 15,
      gender: 'male',
      photo: '/assets/images/dr-kabir-sethi.jpg',
      languages: ['English', 'Hindi'],
      bio: 'Preventive heart checkups, palpitations, hypertension & sports ECG evaluation with calm, clear explanations.',
      licenseNumber: 'MCI-DL-31904',
      issuingCouncil: 'Delhi Medical Council',
      facility: metroHospital,
      deptName: 'Heart & ECG Wing',
      fee: 700,
      roomNo: 'Heart Suite 201',
      ratingAverage: 4.9,
      ratingCount: 176,
      meta: {
        slug: 'dr-vikram-rao',
        specialtySlug: 'cardiology',
        tagline: 'ECG, blood pressure & stress palpitations clarity in 15 mins',
        telehealthAvailable: true,
        telehealthFee: 349,
        followUpIncluded: true,
        nextVideoMins: 10,
        avgWaitMins: 14,
        currentWaitMins: 11,
        servingToken: 6,
        queueCount: 2,
        statusMode: 'open',
        emergencyReady: true,
        distanceKm: 3.4,
        etaMins: 11,
        mapCoords: { x: 78, y: 24, lat: 28.9992, lng: 77.7425 },
        featured: false,
        vibeTags: [
          { label: 'Explains Clearly', emoji: '✨', count: 161, percent: 95 },
          { label: 'On-Time', emoji: '⏱️', count: 144, percent: 91 },
          { label: 'No Pushy Upsells', emoji: '🫶', count: 138, percent: 90 }
        ]
      }
    },
    {
      email: 'nidhi@whereismydoc.test',
      name: 'Dr. Nidhi Kulkarni',
      phone: '+91 98110 10010',
      specialtySlug: 'pediatrics',
      specialty: 'Pediatrician',
      degrees: ['MBBS', 'MD Pediatrics'],
      experienceYears: 9,
      gender: 'female',
      photo: '/assets/images/dr-aanya-mehta.jpg',
      languages: ['English', 'Hindi', 'Marathi'],
      bio: 'Gentle child fever triage, newborn milestones, immunization schedules & allergy care loved by young parents.',
      licenseNumber: 'MCI-MH-66120',
      issuingCouncil: 'Maharashtra Medical Council',
      facility: cityHospital,
      deptName: 'Kids & Wellness Wing',
      fee: 450,
      roomNo: 'Pediatrics 108',
      ratingAverage: 4.9,
      ratingCount: 192,
      meta: {
        slug: 'dr-nidhi-kulkarni',
        specialtySlug: 'pediatrics',
        tagline: 'Parent-friendly fever & vaccination guidance without panic',
        telehealthAvailable: true,
        telehealthFee: 249,
        followUpIncluded: true,
        nextVideoMins: 5,
        avgWaitMins: 10,
        currentWaitMins: 8,
        servingToken: 4,
        queueCount: 1,
        statusMode: 'open',
        emergencyReady: true,
        distanceKm: 1.4,
        etaMins: 6,
        mapCoords: { x: 39, y: 34, lat: 28.9841, lng: 77.7058 },
        featured: true,
        vibeTags: [
          { label: 'Judgment-Free', emoji: '🧠', count: 179, percent: 96 },
          { label: 'Explains Clearly', emoji: '✨', count: 171, percent: 95 },
          { label: 'Clean Clinic', emoji: '🧼', count: 164, percent: 93 }
        ]
      }
    }
  ];

  const doctorMap = {};
  const dfMap = {};

  for (const ds of doctorSeeds) {
    const user = await ensureDoctorUser(ds.name, ds.email, ds.phone);
    user.name = ds.name;
    user.phone = ds.phone;
    await user.save();

    const specDoc = specialtyBySlug[ds.specialtySlug];
    let doc = await Doctor.findOne({ userId: user._id });
    if (!doc) {
      doc = await Doctor.create({
        userId: user._id,
        specialtyId: specDoc._id,
        specialty: ds.specialty,
        licenseNumber: ds.licenseNumber,
        issuingCouncil: ds.issuingCouncil,
        degrees: ds.degrees,
        experienceYears: ds.experienceYears,
        bio: ds.bio,
        languages: ds.languages,
        gender: ds.gender,
        photo: ds.photo,
        verified: true,
        status: 'active',
        ratingAverage: ds.ratingAverage,
        ratingCount: ds.ratingCount
      });
    } else {
      doc.specialtyId = specDoc._id;
      doc.specialty = ds.specialty;
      doc.degrees = ds.degrees;
      doc.experienceYears = ds.experienceYears;
      doc.bio = ds.bio;
      doc.languages = ds.languages;
      doc.gender = ds.gender;
      doc.photo = ds.photo;
      doc.verified = true;
      doc.status = 'active';
      doc.ratingAverage = ds.ratingAverage;
      doc.ratingCount = ds.ratingCount;
      await doc.save();
    }

    const isHospital = ds.facility.type === 'hospital';
    const dept = isHospital ? await ensureDept(ds.facility._id, ds.deptName) : null;
    if (!isHospital) {
      await Department.deleteMany({ facilityId: ds.facility._id });
    }
    let df = await DoctorFacility.findOne({ doctorId: doc._id, facilityId: ds.facility._id });
    if (!df) {
      df = await DoctorFacility.create({
        doctorId: doc._id,
        facilityId: ds.facility._id,
        ...(dept ? { departmentId: dept._id } : {}),
        consultationFee: ds.fee,
        roomNo: ds.roomNo,
        status: 'active',
        weeklySchedule: DEFAULT_SCHEDULE,
        maxPatientsPerSlot: 2
      });
    } else {
      if (dept) df.departmentId = dept._id;
      else df.departmentId = undefined;
      df.consultationFee = ds.fee;
      df.roomNo = ds.roomNo;
      df.status = 'active';
      await df.save();
    }

    await DoctorLiveMeta.updateOne(
      { doctorId: doc._id },
      {
        $set: {
          doctorId: doc._id,
          doctorFacilityId: df._id,
          ...ds.meta
        }
      },
      { upsert: true }
    );

    doctorMap[ds.meta.slug] = doc;
    dfMap[ds.meta.slug] = df;
  }

  // 7. Seed 24/7 Pharmacies
  const pharmacies = [
    {
      name: 'Apollo & Phoenix 24/7 Meds',
      slug: 'phoenix-24x7-meds',
      address: 'Shop 4, Main Saket Crossing, Meerut',
      locality: 'Saket',
      city: 'Meerut',
      phone: '+91 98119 44101',
      open24x7: true,
      openNow: true,
      hoursLabel: 'Open 24 Hours',
      homeDelivery: true,
      deliveryMins: 18,
      distanceKm: 0.6,
      etaMins: 3,
      rating: 4.9,
      stockTags: ['Cold-Chain Insulin', 'Emergency OTC', 'Pediatric Syrups', 'Generic Alternates'],
      mapCoords: { x: 46, y: 48 }
    },
    {
      name: 'CarePlus Night Chemist',
      slug: 'careplus-night-chemist',
      address: 'Near City Care Hospital Gate 2, Saket',
      locality: 'Saket',
      city: 'Meerut',
      phone: '+91 98119 44102',
      open24x7: true,
      openNow: true,
      hoursLabel: 'Open 24 Hours',
      homeDelivery: true,
      deliveryMins: 22,
      distanceKm: 1.3,
      etaMins: 5,
      rating: 4.8,
      stockTags: ['IV & First Aid', 'Rx Verification', 'BP/Sugar Strips'],
      mapCoords: { x: 40, y: 36 }
    },
    {
      name: 'HealthFirst Shastri Nagar Pharmacy',
      slug: 'healthfirst-shastri-nagar',
      address: 'A-12, Central Market, Shastri Nagar',
      locality: 'Shastri Nagar',
      city: 'Meerut',
      phone: '+91 98119 44103',
      open24x7: false,
      openNow: true,
      hoursLabel: 'Open till 11:30 PM',
      homeDelivery: true,
      deliveryMins: 25,
      distanceKm: 2.0,
      etaMins: 8,
      rating: 4.7,
      stockTags: ['Dermatology Topicals', 'Dental Care', 'Fast Home Delivery'],
      mapCoords: { x: 64, y: 60 }
    },
    {
      name: 'Metro LifeSaver 24x7 Dispensary',
      slug: 'metro-lifesaver-24x7',
      address: 'NH-58 Medical Wing, Ganga Nagar',
      locality: 'Ganga Nagar',
      city: 'Meerut',
      phone: '+91 98119 44104',
      open24x7: true,
      openNow: true,
      hoursLabel: 'Open 24 Hours',
      homeDelivery: false,
      deliveryMins: 0,
      distanceKm: 3.3,
      etaMins: 10,
      rating: 4.8,
      stockTags: ['Critical Care', 'Cardiac Meds', 'Surgical Supplies'],
      mapCoords: { x: 76, y: 31 }
    }
  ];
  for (const ph of pharmacies) {
    await Pharmacy.updateOne({ slug: ph.slug }, { $set: ph }, { upsert: true });
  }

  // 8. Seed Sample Appointments, Live Queue, Past Completed Visit, Vibe Reviews, Vault Records, Saved Doctors, Holidays & Partner Application
  const aanyaDoc = doctorMap['dr-aanya-mehta'];
  const aanyaDf = dfMap['dr-aanya-mehta'];
  const rohanDoc = doctorMap['dr-rohan-kapoor'];
  const rohanDf = dfMap['dr-rohan-kapoor'];
  const kavyaDoc = doctorMap['dr-kavya-nair'];
  const kavyaDf = dfMap['dr-kavya-nair'];

  if (patientUser && aanyaDf && rohanDf && kavyaDf) {
    const today = todayISO(0);
    const pastDate = todayISO(-6);

    // Live upcoming appointment (Active spotlight & live queue #14)
    const liveSlotKey = `${aanyaDf._id}_${today}_LIVE14`;
    let liveAppt = await Appointment.findOne({ slotKey: liveSlotKey });
    if (!liveAppt) {
      liveAppt = await Appointment.create({
        patientId: patientUser._id,
        doctorFacilityId: aanyaDf._id,
        appointmentDate: today,
        timeSlot: '11:30 AM',
        slotKey: liveSlotKey,
        tokenNo: 14,
        status: 'confirmed',
        patientSnapshot: { name: patientUser.name || 'Aarav Sharma', phone: patientUser.phone || '+91 98110 12345', relation: 'Self' },
        reason: 'Sudden acne flare-up & barrier check',
        paymentMethod: 'clinic',
        feeSnapshot: 500,
        source: 'online'
      });
    }
    await BookingExtension.updateOne(
      { appointmentId: liveAppt._id },
      { $set: { appointmentId: liveAppt._id, visitMode: 'in_clinic', notifyWhatsApp: true, notifyPush: true, leaveInMins: 14 } },
      { upsert: true }
    );

    // Past completed appointment (ready for review or follow-up)
    const pastSlotKey = `${rohanDf._id}_${pastDate}_PAST09`;
    let pastAppt = await Appointment.findOne({ slotKey: pastSlotKey });
    if (!pastAppt) {
      pastAppt = await Appointment.create({
        patientId: patientUser._id,
        doctorFacilityId: rohanDf._id,
        appointmentDate: pastDate,
        timeSlot: '06:15 PM',
        slotKey: pastSlotKey,
        tokenNo: 9,
        status: 'completed',
        patientSnapshot: { name: patientUser.name || 'Aarav Sharma', phone: patientUser.phone || '+91 98110 12345', relation: 'Self' },
        reason: 'Seasonal viral fever & throat soreness',
        paymentMethod: 'online',
        feeSnapshot: 249,
        source: 'online',
        completedAt: new Date(Date.now() - 6 * 86400000)
      });
    }
    await BookingExtension.updateOne(
      { appointmentId: pastAppt._id },
      { $set: { appointmentId: pastAppt._id, visitMode: 'video', reviewed: true } },
      { upsert: true }
    );

    // Walk-in & checked-in queue patients for Clinic Dashboard (/clinic-dashboard)
    const queueSeed = [
      { key: `${aanyaDf._id}_${today}_Q11`, token: 11, name: 'Riya Chauhan', time: '11:00 AM', status: 'in_consultation', reason: 'Hair fall follow-up', source: 'online' },
      { key: `${aanyaDf._id}_${today}_Q12`, token: 12, name: 'Karan Arora', time: '11:15 AM', status: 'checked_in', reason: 'Dry scalp & rash', source: 'walk_in' },
      { key: `${aanyaDf._id}_${today}_Q13`, token: 13, name: 'Neha Bansal', time: '11:25 AM', status: 'confirmed', reason: 'Sunscreen sensitivity check', source: 'online' }
    ];
    for (const q of queueSeed) {
      await Appointment.updateOne(
        { slotKey: q.key },
        {
          $setOnInsert: {
            patientId: patientUser._id,
            doctorFacilityId: aanyaDf._id,
            appointmentDate: today,
            timeSlot: q.time,
            slotKey: q.key,
            tokenNo: q.token,
            status: q.status,
            patientSnapshot: { name: q.name, phone: '+91 98100 55' + q.token + '1', relation: 'Self' },
            reason: q.reason,
            paymentMethod: 'clinic',
            feeSnapshot: 500,
            source: q.source
          }
        },
        { upsert: true }
      );
    }

    // Health Records in Vault
    const vaultCount = await HealthRecord.countDocuments({ userId: patientUser._id });
    if (vaultCount === 0) {
      await HealthRecord.insertMany([
        {
          userId: patientUser._id,
          title: 'Evening Fever & Throat Recovery Rx',
          category: 'prescription',
          doctorName: 'Dr. Rohan Kapoor',
          facilityName: 'Evening Care Clinic',
          recordDate: pastDate,
          fileType: 'PDF',
          notes: 'Paracetamol SOS, warm saline gargles x3/day, hydration 3L. Follow-up free within 5 days.'
        },
        {
          userId: patientUser._id,
          title: 'Complete Blood Count (CBC) + Vitamin D Panel',
          category: 'lab_report',
          doctorName: 'MedVault Pathology',
          facilityName: 'MedVault Precision Diagnostics',
          recordDate: todayISO(-14),
          fileType: 'PDF',
          notes: 'Hb 14.2 g/dL, Vitamin D 26 ng/mL (mildly low), WBC normal.'
        },
        {
          userId: patientUser._id,
          title: 'Skin Consultation Receipt — #WMD-4092',
          category: 'bill',
          doctorName: 'Dr. Aanya Mehta',
          facilityName: 'City Care Hospital',
          recordDate: todayISO(-28),
          fileType: 'PDF',
          notes: '₹500 Paid via UPI • Eligible for corporate reimbursement.'
        }
      ]);
    }

    // Saved Items
    const savedCount = await SavedItem.countDocuments({ userId: patientUser._id });
    if (savedCount === 0) {
      await SavedItem.insertMany([
        { userId: patientUser._id, doctorId: aanyaDoc._id, listName: 'Skin & Dental' },
        { userId: patientUser._id, doctorId: rohanDoc._id, listName: 'My Regulars' },
        { userId: patientUser._id, doctorId: kavyaDoc._id, listName: 'My Regulars' },
        { userId: patientUser._id, doctorId: doctorMap['dr-meera-iyer']._id, listName: 'Family' }
      ]);
    }

    // Patient family members & location preference
    if (!patientUser.familyMembers || patientUser.familyMembers.length === 0) {
      patientUser.familyMembers = [
        { name: 'Sunita Sharma (Mom)', relation: 'Mother', age: 52, gender: 'female' },
        { name: 'Raghav Sharma (Brother)', relation: 'Brother', age: 19, gender: 'male' }
      ];
      await patientUser.save();
    }

    // Vibe Reviews
    const vibeCount = await ReviewVibeMeta.countDocuments({});
    if (vibeCount === 0) {
      await ReviewVibeMeta.insertMany([
        {
          doctorId: aanyaDoc._id,
          waitAccuracy: 'shorter',
          waitReportedMins: 7,
          vibeTags: ['Explains Clearly', 'No Pushy Upsells', 'On-Time'],
          reviewerName: 'Ananya S.'
        },
        {
          doctorId: aanyaDoc._id,
          waitAccuracy: 'exact',
          waitReportedMins: 10,
          vibeTags: ['Judgment-Free', 'Explains Clearly', 'Clean Clinic'],
          reviewerName: 'Kshitij R.'
        },
        {
          doctorId: kavyaDoc._id,
          waitAccuracy: 'exact',
          waitReportedMins: 6,
          vibeTags: ['Judgment-Free', 'Explains Clearly', 'On-Time'],
          reviewerName: 'Anonymous'
        },
        {
          doctorId: rohanDoc._id,
          waitAccuracy: 'exact',
          waitReportedMins: 12,
          vibeTags: ['Fair Fees', 'Explains Clearly', 'Clean Clinic'],
          reviewerName: 'Aarav S.'
        }
      ]);
    }
  }

  // RBAC Staff Accounts (Receptionist & Solo Doctor) + FacilityStaff links across all 5 facilities + Verified Reviews + Counter sync
  const { FacilityStaff: FacilityStaffModel, Counter: CounterModel } = require('./models');
  let providerHash = null;
  try { providerHash = await require('bcryptjs').hash('Provider123!', 10); }
  catch { try { providerHash = await require('bcrypt').hash('Provider123!', 10); } catch {} }

  async function ensureRoleUser(name, email, phone, role) {
    let u = await User.findOne({ email });
    if (!u) {
      u = await User.create({
        name,
        email,
        phone,
        passwordHash: providerHash || patientUser?.passwordHash,
        role,
        city: 'Meerut'
      });
    } else {
      u.role = role;
      if (providerHash) u.passwordHash = providerHash;
      await u.save();
    }
    return u;
  }

  const receptionistUser = await ensureRoleUser('Priya Nair (Front Desk)', 'receptionist@whereismydoc.test', '+91 98110 22222', 'receptionist');
  const soloDoctorUser = await ensureRoleUser('Dr. Rohan Kapoor (Solo Practice)', 'solo@whereismydoc.test', '+91 98110 44444', 'solo_doctor');

  const staffFacilities = [cityHospital, eveningClinic, pulseUrgentClinic, medvaultLab, metroHospital].filter(Boolean);
  for (const fac of staffFacilities) {
    await FacilityStaffModel.updateOne(
      { userId: receptionistUser._id, facilityId: fac._id },
      { $setOnInsert: { userId: receptionistUser._id, facilityId: fac._id, permissions: ['manage_queue', 'view_appointments', 'check_in_walkin'], status: 'active' } },
      { upsert: true }
    );
  }
  if (eveningClinic && soloDoctorUser) {
    await FacilityStaffModel.updateOne(
      { userId: soloDoctorUser._id, facilityId: eveningClinic._id },
      { $setOnInsert: { userId: soloDoctorUser._id, facilityId: eveningClinic._id, permissions: ['manage_queue', 'manage_schedule', 'reply_reviews'], status: 'active' } },
      { upsert: true }
    );
  }

  // Clean legacy unlinked ReviewVibeMeta entries before upserting canonical linked Reviews
  await ReviewVibeMeta.deleteMany({ appointmentId: { $exists: false } });

  // Canonical Reviews linked to completed appointments + ReviewVibeMeta
  const reviewSpecs = [
    {
      doc: aanyaDoc,
      df: aanyaDf,
      slotSuffix: 'REV_AANYA_1',
      tokenNo: 6,
      date: todayISO(-4),
      timeSlot: '11:00 AM',
      reviewer: 'Ananya S.',
      rating: 5,
      comment: 'Explained a clear 3-step routine with zero expensive add-ons.',
      vibeTags: ['Explains Clearly', 'No Pushy Upsells', 'On-Time'],
      waitAccuracy: 'shorter',
      waitReportedMins: 7
    },
    {
      doc: aanyaDoc,
      df: aanyaDf,
      slotSuffix: 'REV_AANYA_2',
      tokenNo: 7,
      date: todayISO(-8),
      timeSlot: '12:15 PM',
      reviewer: 'Kshitij R.',
      rating: 5,
      comment: 'Walked in right on token call. Super friendly clinic vibe.',
      vibeTags: ['Judgment-Free', 'Explains Clearly', 'Clean Clinic'],
      waitAccuracy: 'exact',
      waitReportedMins: 10
    },
    {
      doc: kavyaDoc,
      df: kavyaDf,
      slotSuffix: 'REV_KAVYA_1',
      tokenNo: 4,
      date: todayISO(-5),
      timeSlot: '04:30 PM',
      reviewer: 'Verified Patient',
      rating: 5,
      comment: 'Felt genuinely heard and never rushed. Practical burnout & sleep steps.',
      vibeTags: ['Judgment-Free', 'Explains Clearly', 'On-Time'],
      waitAccuracy: 'exact',
      waitReportedMins: 6
    },
    {
      doc: rohanDoc,
      df: rohanDf,
      slotSuffix: 'REV_ROHAN_1',
      tokenNo: 8,
      date: todayISO(-6),
      timeSlot: '06:00 PM',
      reviewer: 'Aarav S.',
      rating: 5,
      comment: 'Fast evening check and honest fever recovery advice.',
      vibeTags: ['Fair Fees', 'Explains Clearly', 'Clean Clinic'],
      waitAccuracy: 'exact',
      waitReportedMins: 12
    }
  ];

  for (const rs of reviewSpecs) {
    if (!patientUser || !rs.doc || !rs.df) continue;
    const revSlotKey = `${rs.df._id}_${rs.date}_${rs.slotSuffix}`;
    let revAppt = await Appointment.findOne({ slotKey: revSlotKey });
    if (!revAppt) {
      revAppt = await Appointment.create({
        patientId: patientUser._id,
        doctorFacilityId: rs.df._id,
        appointmentDate: rs.date,
        timeSlot: rs.timeSlot,
        slotKey: revSlotKey,
        tokenNo: rs.tokenNo,
        status: 'completed',
        patientSnapshot: { name: rs.reviewer, phone: '+91 98110 12345', relation: 'Self' },
        reason: 'Verified Consultation',
        paymentMethod: 'online',
        feeSnapshot: 500,
        source: 'online',
        completedAt: new Date(Date.now() - 4 * 86400000)
      });
    }
    let rev = await Review.findOne({ appointmentId: revAppt._id });
    if (!rev) {
      rev = await Review.create({
        patientId: patientUser._id,
        doctorId: rs.doc._id,
        appointmentId: revAppt._id,
        rating: rs.rating,
        comment: rs.comment,
        tags: rs.vibeTags,
        status: 'visible'
      });
    }
    await ReviewVibeMeta.updateOne(
      { appointmentId: revAppt._id },
      {
        $set: {
          reviewId: rev._id,
          appointmentId: revAppt._id,
          doctorId: rs.doc._id,
          waitAccuracy: rs.waitAccuracy,
          waitReportedMins: rs.waitReportedMins,
          vibeTags: rs.vibeTags,
          anonymous: rs.reviewer === 'Verified Patient',
          reviewerName: rs.reviewer
        }
      },
      { upsert: true }
    );
  }

  // Sync Counter tokens per (doctorFacilityId, appointmentDate) from existing appointments
  const maxTokens = await Appointment.aggregate([
    { $match: { tokenNo: { $gt: 0 } } },
    { $group: { _id: { df: '$doctorFacilityId', date: '$appointmentDate' }, maxToken: { $max: '$tokenNo' } } }
  ]);
  for (const mt of maxTokens) {
    if (!mt._id?.df || !mt._id?.date) continue;
    const key = `token:${mt._id.df}:${mt._id.date}`;
    await CounterModel.updateOne(
      { key },
      { $max: { value: mt.maxToken }, $setOnInsert: { key } },
      { upsert: true }
    );
  }

  // Sample Clinic Holiday & Partner Onboarding Application
  if (cityHospital) {
    const holCount = await ClinicHoliday.countDocuments({ facilityId: cityHospital._id });
    if (holCount === 0) {
      await ClinicHoliday.create({
        facilityId: cityHospital._id,
        doctorId: aanyaDoc?._id,
        title: 'Republic Day Morning Break',
        startDate: '2027-01-26',
        endDate: '2027-01-26',
        mode: 'reduced_hours',
        note: 'Evening walk-in open 4 PM – 8 PM only'
      });
    }
  }

  await PartnerApplication.updateOne(
    { trackingCode: 'WMD-PARTNER-2041' },
    {
      $setOnInsert: {
        clinicName: 'ClearSkin & Wellness Studio',
        clinicType: 'clinic',
        ownerName: 'Dr. Simran Bedi',
        email: 'simran@clearskin.in',
        phone: '+91 98118 90011',
        registrationNumber: 'UPMC-2026-9918',
        city: 'Meerut',
        locality: 'Saket',
        address: '44 Boundary Road, Saket, Meerut',
        specialties: ['Dermatology', 'General Medicine'],
        consultationFee: 500,
        hoursLabel: '10:00 AM – 08:00 PM',
        status: 'under_verification',
        trackingCode: 'WMD-PARTNER-2041'
      }
    },
    { upsert: true }
  );

  console.log('WhereismyDr. 29-page rich seed complete!');
  if (!skipDisconnect) {
    await mongoose.disconnect();
  }
}

module.exports = { runWmdSeed };

if (require.main === module) {
  runWmdSeed().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
