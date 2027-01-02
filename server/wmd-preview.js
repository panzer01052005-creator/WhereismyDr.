const express = require('express');
const crypto = require('crypto');
const {
  isValidIndianPincode,
  lookupIndianPincode,
  parseCoords,
  reverseGeocodeCoords,
  resolveRegistrationLocation
} = require('../lib/pincode-lookup');

const router = express.Router();

function todayISO(offset = 0) {
  return new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
}

function getStore() {
  if (!global.__wmdPreviewStore) {
    const facilities = [
      {
        id: 'fac-city-care',
        slug: 'city-care-hospital',
        name: 'City Care Hospital',
        category: 'hospital',
        type: 'hospital',
        address: '12 Sector Road, Saket, Meerut',
        locality: 'Saket',
        city: 'Meerut',
        phone: '+91 121 245 0000',
        ambulancePhone: '+91 121 264 0108',
        description: '24/7 multispecialty hospital with trauma triage, diagnostics, and specialist outpatient wings.',
        emergency24x7: true,
        amenities: ['24/7 ER & Trauma', 'On-Site Pharmacy', 'ECG & Digital X-Ray', 'UPI / Card Accepted', 'Wheelchair Ramp', 'Valet Parking'],
        insurance: ['Star Health', 'HDFC Ergo', 'ICICI Lombard', 'Niva Bupa', 'CGHS / Ayushman'],
        photos: ['/assets/images/hospital-exterior.jpg', '/assets/images/clinic-lobby.jpg', '/assets/images/clinic-exam-room.jpg'],
        cleanlinessRating: 4.9,
        labHomeCollection: true,
        parkingAvailable: true,
        wheelchairAccess: true,
        emergencyWaitMins: 4,
        erBedsAvailable: 11,
        doctorsOnDutyCount: 4,
        distanceKm: 1.4,
        etaMins: 6,
        testsOffered: ['24/7 Trauma Triage', 'Digital X-Ray', 'ECG', 'Full Blood Panel'],
        mapCoords: { x: 42, y: 38 }
      },
      {
        id: 'fac-evening-care',
        slug: 'evening-care-clinic',
        name: 'Evening Care Clinic',
        category: 'clinic',
        type: 'clinic',
        address: '4 Shastri Nagar, Meerut',
        locality: 'Shastri Nagar',
        city: 'Meerut',
        phone: '+91 121 245 0111',
        ambulancePhone: '+91 121 245 0111',
        description: 'Friendly evening outpatient clinic open late with fast walk-in queues and digital prescriptions.',
        emergency24x7: false,
        amenities: ['Evening Walk-In Queue', 'Free Wi-Fi', 'UPI / Card Accepted', 'Digital Rx', 'Air-Conditioned Lounge'],
        insurance: ['Star Health', 'HDFC Ergo', 'Cashless UPI'],
        photos: ['/assets/images/clinic-lobby.jpg', '/assets/images/clinic-exam-room.jpg', '/assets/images/hospital-exterior.jpg'],
        cleanlinessRating: 4.8,
        labHomeCollection: false,
        parkingAvailable: true,
        wheelchairAccess: true,
        emergencyWaitMins: 8,
        erBedsAvailable: 0,
        doctorsOnDutyCount: 2,
        distanceKm: 1.1,
        etaMins: 5,
        testsOffered: ['Rapid Strep & Dengue', 'Blood Sugar', 'Nebulization'],
        mapCoords: { x: 58, y: 46 }
      },
      {
        id: 'fac-pulsepoint',
        slug: 'pulsepoint-urgent-clinic',
        name: 'PulsePoint Urgent & Wellness Clinic',
        category: 'clinic',
        type: 'clinic',
        address: 'Plot 14, Circular Road, Saket, Meerut',
        locality: 'Saket',
        city: 'Meerut',
        phone: '+91 98114 22019',
        ambulancePhone: '+91 98114 22000',
        description: 'Zero-chaos modern outpatient clinic designed for quick skin, ortho, dental, and urgent fever visits.',
        emergency24x7: true,
        amenities: ['Late Night till 11:30 PM', 'Live Queue Screen', 'Female Doctor Lounge', 'Wheelchair Friendly', 'Parking'],
        insurance: ['Star Health', 'Niva Bupa', 'Acko Health', 'HDFC Ergo'],
        photos: ['/assets/images/clinic-exam-room.jpg', '/assets/images/clinic-lobby.jpg', '/assets/images/lab-diagnostic.jpg'],
        cleanlinessRating: 4.9,
        labHomeCollection: true,
        parkingAvailable: true,
        wheelchairAccess: true,
        emergencyWaitMins: 6,
        erBedsAvailable: 3,
        doctorsOnDutyCount: 3,
        distanceKm: 0.8,
        etaMins: 4,
        testsOffered: ['Walk-In Stitches & Dressing', 'ECG', 'Allergy Patch', 'Dental X-Ray'],
        mapCoords: { x: 34, y: 55 }
      },
      {
        id: 'fac-medvault',
        slug: 'medvault-diagnostics',
        name: 'MedVault Precision Diagnostics & Lab',
        category: 'diagnostic',
        type: 'clinic',
        address: 'B-22, Sector 3, Shastri Nagar, Meerut',
        locality: 'Shastri Nagar',
        city: 'Meerut',
        phone: '+91 98115 33090',
        ambulancePhone: '+91 98115 33090',
        description: 'NABL-grade digital pathology, 3T MRI, low-dose X-ray & 30-min home sample collection synced to your Vault.',
        emergency24x7: false,
        amenities: ['Home Sample Collection', 'Same-Day Vault Reports', '3T MRI & Ultrasound', 'Sterile Pods', 'Dedicated Parking'],
        insurance: ['Star Health', 'Care Health', 'Corporate Cashless'],
        photos: ['/assets/images/lab-diagnostic.jpg', '/assets/images/clinic-lobby.jpg'],
        cleanlinessRating: 4.9,
        labHomeCollection: true,
        parkingAvailable: true,
        wheelchairAccess: true,
        emergencyWaitMins: 0,
        erBedsAvailable: 0,
        doctorsOnDutyCount: 3,
        distanceKm: 2.1,
        etaMins: 9,
        testsOffered: ['Full Body Checkup (72 tests)', 'Thyroid + Vitamin D + B12', '3T MRI Scan', 'Ultrasound'],
        mapCoords: { x: 68, y: 63 }
      },
      {
        id: 'fac-metro',
        slug: 'metro-trauma-hospital',
        name: 'Metro Trauma & Heart Hospital',
        category: 'hospital',
        type: 'hospital',
        address: 'NH-58 Bypass Junction, Ganga Nagar, Meerut',
        locality: 'Ganga Nagar',
        city: 'Meerut',
        phone: '+91 121 404 9111',
        ambulancePhone: '+91 121 404 9108',
        description: '24/7 Level-1 emergency, cardiac cath lab, pediatric ICU, and rapid triage desk with live ER wait visibility.',
        emergency24x7: true,
        amenities: ['24/7 Trauma ER', 'Cardiac Cath Lab', 'ALS Ambulance Dispatch', 'On-Site 24/7 Pharmacy', 'Wheelchair & Lift'],
        insurance: ['All Major Insurers', 'Star Health', 'HDFC Ergo', 'ICICI Lombard'],
        photos: ['/assets/images/hospital-exterior.jpg', '/assets/images/lab-diagnostic.jpg', '/assets/images/clinic-lobby.jpg'],
        cleanlinessRating: 4.7,
        labHomeCollection: true,
        parkingAvailable: true,
        wheelchairAccess: true,
        emergencyWaitMins: 3,
        erBedsAvailable: 14,
        doctorsOnDutyCount: 2,
        distanceKm: 3.4,
        etaMins: 11,
        testsOffered: ['24/7 Cardiac Cath Lab', 'Trauma CT Scan', 'Pediatric Emergency', 'ICU Support'],
        mapCoords: { x: 75, y: 27 }
      }
    ];

    const facBySlug = Object.fromEntries(facilities.map((f) => [f.slug, f]));

    const doctors = [
      {
        id: 'doc-aanya', slug: 'dr-aanya-mehta', doctorFacilityId: 'df-aanya',
        name: 'Dr. Aanya Mehta', specialty: 'Dermatologist', specialtySlug: 'dermatology',
        degrees: ['MBBS', 'MD Dermatology (AIIMS)'], experienceYears: 9, gender: 'female',
        photo: '/assets/images/dr-aanya-mehta.jpg', languages: ['English', 'Hindi'],
        bio: 'Evidence-first skin & hair specialist trusted by students and young professionals for clear routines with zero unnecessary procedures.',
        licenseNumber: 'MCI-DL-48219', issuingCouncil: 'Delhi Medical Council', verified: true,
        ratingAverage: '4.9', ratingCount: 184, consultationFee: 500, roomNo: 'Suite 204',
        facility: facBySlug['city-care-hospital'],
        tagline: 'Acne, hair fall & barrier repair with realistic routines',
        telehealthAvailable: true, telehealthFee: 299, followUpIncluded: true, nextVideoMins: 7,
        avgWaitMins: 10, currentWaitMins: 9, servingToken: 11, queueCount: 3, statusMode: 'open',
        emergencyReady: false, distanceKm: 1.4, etaMins: 6, mapCoords: { x: 36, y: 36 }, featured: true,
        vibeTags: [
          { label: 'Explains Clearly', emoji: '✨', count: 162, percent: 94 },
          { label: 'No Pushy Upsells', emoji: '🫶', count: 149, percent: 91 },
          { label: 'On-Time', emoji: '⏱️', count: 138, percent: 89 },
          { label: 'Judgment-Free', emoji: '🧠', count: 131, percent: 95 }
        ]
      },
      {
        id: 'doc-rohan', slug: 'dr-rohan-kapoor', doctorFacilityId: 'df-rohan',
        name: 'Dr. Rohan Kapoor', specialty: 'General Physician', specialtySlug: 'general-medicine',
        degrees: ['MBBS', 'MD Internal Medicine'], experienceYears: 11, gender: 'male',
        photo: '/assets/images/dr-rohan-kapoor.jpg', languages: ['English', 'Hindi', 'Punjabi'],
        bio: 'Quick, empathetic diagnosis for seasonal fevers, viral infections, fatigue, stomach bugs, and lifestyle health checks.',
        licenseNumber: 'MCI-UP-55104', issuingCouncil: 'UP Medical Council', verified: true,
        ratingAverage: '4.8', ratingCount: 242, consultationFee: 400, roomNo: 'Room 102',
        facility: facBySlug['evening-care-clinic'],
        tagline: 'Fast evening walk-in triage & clear viral fever recovery plans',
        telehealthAvailable: true, telehealthFee: 249, followUpIncluded: true, nextVideoMins: 5,
        avgWaitMins: 14, currentWaitMins: 12, servingToken: 16, queueCount: 3, statusMode: 'open',
        emergencyReady: true, distanceKm: 1.1, etaMins: 5, mapCoords: { x: 58, y: 44 }, featured: true,
        vibeTags: [
          { label: 'Explains Clearly', emoji: '✨', count: 210, percent: 93 },
          { label: 'Fair Fees', emoji: '💸', count: 196, percent: 92 },
          { label: 'On-Time', emoji: '⏱️', count: 185, percent: 88 },
          { label: 'Clean Clinic', emoji: '🧼', count: 174, percent: 90 }
        ]
      },
      {
        id: 'doc-kavya', slug: 'dr-kavya-nair', doctorFacilityId: 'df-kavya',
        name: 'Dr. Kavya Nair', specialty: 'Psychiatrist & Therapist', specialtySlug: 'mental-health',
        degrees: ['MBBS', 'MD Psychiatry (NIMHANS)'], experienceYears: 8, gender: 'female',
        photo: '/assets/images/dr-kavya-nair.jpg', languages: ['English', 'Hindi', 'Malayalam'],
        bio: 'Judgment-free mental health & therapy sessions for burnout, anxiety, sleep struggles, ADHD assessment, and college/work stress.',
        licenseNumber: 'MCI-KA-77213', issuingCouncil: 'Karnataka Medical Council', verified: true,
        ratingAverage: '4.9', ratingCount: 158, consultationFee: 650, roomNo: 'Quiet Suite 3',
        facility: facBySlug['pulsepoint-urgent-clinic'],
        tagline: 'Unhurried 30-min safe conversations & structured sleep recovery',
        telehealthAvailable: true, telehealthFee: 299, followUpIncluded: true, nextVideoMins: 6,
        avgWaitMins: 8, currentWaitMins: 6, servingToken: 5, queueCount: 1, statusMode: 'open',
        emergencyReady: false, distanceKm: 0.8, etaMins: 4, mapCoords: { x: 32, y: 56 }, featured: true,
        vibeTags: [
          { label: 'Judgment-Free', emoji: '🧠', count: 152, percent: 98 },
          { label: 'Explains Clearly', emoji: '✨', count: 141, percent: 94 },
          { label: 'On-Time', emoji: '⏱️', count: 136, percent: 92 },
          { label: 'No Pushy Upsells', emoji: '🫶', count: 129, percent: 95 }
        ]
      },
      {
        id: 'doc-arjun', slug: 'dr-arjun-verma', doctorFacilityId: 'df-arjun',
        name: 'Dr. Arjun Verma', specialty: 'Dentist', specialtySlug: 'dental',
        degrees: ['BDS', 'MDS Endodontics'], experienceYears: 7, gender: 'male',
        photo: '/assets/images/dr-arjun-verma.jpg', languages: ['English', 'Hindi'],
        bio: 'Gentle, transparent dental care: wisdom tooth extractions, painless single-sitting RCT, cleanings & clear aligner consults.',
        licenseNumber: 'DCI-UP-31892', issuingCouncil: 'UP Dental Council', verified: true,
        ratingAverage: '4.8', ratingCount: 129, consultationFee: 450, roomNo: 'Dental Bay B',
        facility: facBySlug['pulsepoint-urgent-clinic'],
        tagline: 'Upfront dental pricing before any X-ray or procedure begins',
        telehealthAvailable: true, telehealthFee: 199, followUpIncluded: true, nextVideoMins: 12,
        avgWaitMins: 15, currentWaitMins: 14, servingToken: 8, queueCount: 2, statusMode: 'open',
        emergencyReady: true, distanceKm: 0.8, etaMins: 4, mapCoords: { x: 20, y: 68 }, featured: true,
        vibeTags: [
          { label: 'No Pushy Upsells', emoji: '🫶', count: 118, percent: 96 },
          { label: 'Clean Clinic', emoji: '🧼', count: 114, percent: 94 },
          { label: 'Fair Fees', emoji: '💸', count: 109, percent: 91 }
        ]
      },
      {
        id: 'doc-meera', slug: 'dr-meera-iyer', doctorFacilityId: 'df-meera',
        name: 'Dr. Meera Iyer', specialty: "Women's Health (OB-GYN)", specialtySlug: 'gynecology',
        degrees: ['MBBS', 'MS OB-GYN'], experienceYears: 14, gender: 'female',
        photo: '/assets/images/dr-meera-iyer.jpg', languages: ['English', 'Hindi', 'Tamil'],
        bio: 'Warm, judgment-free women’s healthcare specializing in PCOS management, menstrual comfort, preventive screenings & UTI relief.',
        licenseNumber: 'MCI-TN-22901', issuingCouncil: 'Medical Council of India', verified: true,
        ratingAverage: '4.9', ratingCount: 215, consultationFee: 600, roomNo: 'Wing B-301',
        facility: facBySlug['city-care-hospital'],
        tagline: 'PCOS & cycle clarity with zero stigma and thorough listening',
        telehealthAvailable: true, telehealthFee: 299, followUpIncluded: true, nextVideoMins: 10,
        avgWaitMins: 20, currentWaitMins: 18, servingToken: 14, queueCount: 4, statusMode: 'open',
        emergencyReady: false, distanceKm: 1.4, etaMins: 6, mapCoords: { x: 78, y: 62 }, featured: true,
        vibeTags: [
          { label: 'Judgment-Free', emoji: '🧠', count: 207, percent: 97 },
          { label: 'Explains Clearly', emoji: '✨', count: 194, percent: 94 },
          { label: 'Clean Clinic', emoji: '🧼', count: 181, percent: 92 }
        ]
      },
      {
        id: 'doc-kabir', slug: 'dr-kabir-sethi', doctorFacilityId: 'df-kabir',
        name: 'Dr. Kabir Sethi', specialty: 'Orthopedic & Sports', specialtySlug: 'orthopedics',
        degrees: ['MBBS', 'MS Orthopedics'], experienceYears: 10, gender: 'male',
        photo: '/assets/images/dr-kabir-sethi.jpg', languages: ['English', 'Hindi'],
        bio: 'Sports injuries, runners knee, tech-neck & physiotherapy-first spine recovery — helping you move pain-free without unnecessary surgery.',
        licenseNumber: 'MCI-DL-64902', issuingCouncil: 'Delhi Medical Council', verified: true,
        ratingAverage: '4.8', ratingCount: 112, consultationFee: 550, roomNo: 'Ortho Suite 2',
        facility: facBySlug['pulsepoint-urgent-clinic'],
        tagline: 'Rehab-first sports & posture recovery plans with guided exercises',
        telehealthAvailable: true, telehealthFee: 279, followUpIncluded: true, nextVideoMins: 9,
        avgWaitMins: 12, currentWaitMins: 11, servingToken: 7, queueCount: 2, statusMode: 'open',
        emergencyReady: true, distanceKm: 0.8, etaMins: 4, mapCoords: { x: 18, y: 28 }, featured: true,
        vibeTags: [
          { label: 'Explains Clearly', emoji: '✨', count: 104, percent: 94 },
          { label: 'On-Time', emoji: '⏱️', count: 98, percent: 90 }
        ]
      },
      {
        id: 'doc-tanya', slug: 'dr-tanya-malhotra', doctorFacilityId: 'df-tanya',
        name: 'Dr. Tanya Malhotra', specialty: 'Eye Specialist', specialtySlug: 'ophthalmology',
        degrees: ['MBBS', 'MS Ophthalmology'], experienceYears: 6, gender: 'female',
        photo: '/assets/images/dr-tanya-malhotra.jpg', languages: ['English', 'Hindi'],
        bio: 'Digital eye strain, contact lens fitting, dry-eye therapy & accurate power checks tailored for creators and coders.',
        licenseNumber: 'MCI-UP-88211', issuingCouncil: 'UP Medical Council', verified: true,
        ratingAverage: '4.9', ratingCount: 94, consultationFee: 450, roomNo: 'Optics Bay 1',
        facility: facBySlug['evening-care-clinic'],
        tagline: 'Quick 10-min vision & digital dry-eye tuneups until 9 PM',
        telehealthAvailable: true, telehealthFee: 249, followUpIncluded: true, nextVideoMins: 4,
        avgWaitMins: 9, currentWaitMins: 8, servingToken: 9, queueCount: 1, statusMode: 'open',
        emergencyReady: false, distanceKm: 1.1, etaMins: 5, mapCoords: { x: 54, y: 72 }, featured: false,
        vibeTags: [
          { label: 'On-Time', emoji: '⏱️', count: 89, percent: 95 },
          { label: 'Clean Clinic', emoji: '🧼', count: 86, percent: 94 }
        ]
      },
      {
        id: 'doc-dev', slug: 'dr-dev-sharma', doctorFacilityId: 'df-dev',
        name: 'Dr. Dev Sharma', specialty: 'ENT Specialist', specialtySlug: 'ent',
        degrees: ['MBBS', 'MS ENT & Head-Neck'], experienceYears: 13, gender: 'male',
        photo: '/assets/images/dr-rohan-kapoor.jpg', languages: ['English', 'Hindi'],
        bio: 'Sinus migraine, blocked ear, tonsils, voice fatigue & allergy specialist with gentle endoscopic checkups.',
        licenseNumber: 'MCI-UP-40188', issuingCouncil: 'UP Medical Council', verified: true,
        ratingAverage: '4.7', ratingCount: 141, consultationFee: 500, roomNo: 'ENT Suite 105',
        facility: facBySlug['metro-trauma-hospital'],
        tagline: 'Sinus headaches, blocked ears & sore throat relief without heavy antibiotics',
        telehealthAvailable: true, telehealthFee: 299, followUpIncluded: true, nextVideoMins: 15,
        avgWaitMins: 24, currentWaitMins: 22, servingToken: 19, queueCount: 5, statusMode: 'open',
        emergencyReady: true, distanceKm: 3.4, etaMins: 11, mapCoords: { x: 80, y: 40 }, featured: false,
        vibeTags: [
          { label: 'Explains Clearly', emoji: '✨', count: 126, percent: 90 },
          { label: 'Fair Fees', emoji: '💸', count: 112, percent: 86 }
        ]
      },
      {
        id: 'doc-vikram', slug: 'dr-vikram-rao', doctorFacilityId: 'df-vikram',
        name: 'Dr. Vikram Rao', specialty: 'Cardiologist', specialtySlug: 'cardiology',
        degrees: ['MBBS', 'MD', 'DM Cardiology'], experienceYears: 15, gender: 'male',
        photo: '/assets/images/dr-kabir-sethi.jpg', languages: ['English', 'Hindi'],
        bio: 'Preventive heart checkups, palpitations, hypertension & sports ECG evaluation with calm, clear explanations.',
        licenseNumber: 'MCI-DL-31904', issuingCouncil: 'Delhi Medical Council', verified: true,
        ratingAverage: '4.9', ratingCount: 176, consultationFee: 700, roomNo: 'Heart Suite 201',
        facility: facBySlug['metro-trauma-hospital'],
        tagline: 'ECG, blood pressure & stress palpitations clarity in 15 mins',
        telehealthAvailable: true, telehealthFee: 349, followUpIncluded: true, nextVideoMins: 10,
        avgWaitMins: 14, currentWaitMins: 11, servingToken: 6, queueCount: 2, statusMode: 'open',
        emergencyReady: true, distanceKm: 3.4, etaMins: 11, mapCoords: { x: 76, y: 20 }, featured: false,
        vibeTags: [
          { label: 'Explains Clearly', emoji: '✨', count: 161, percent: 95 },
          { label: 'On-Time', emoji: '⏱️', count: 144, percent: 91 }
        ]
      },
      {
        id: 'doc-nidhi', slug: 'dr-nidhi-kulkarni', doctorFacilityId: 'df-nidhi',
        name: 'Dr. Nidhi Kulkarni', specialty: 'Pediatrician', specialtySlug: 'pediatrics',
        degrees: ['MBBS', 'MD Pediatrics'], experienceYears: 9, gender: 'female',
        photo: '/assets/images/dr-aanya-mehta.jpg', languages: ['English', 'Hindi', 'Marathi'],
        bio: 'Gentle child fever triage, newborn milestones, immunization schedules & allergy care loved by young parents.',
        licenseNumber: 'MCI-MH-66120', issuingCouncil: 'Maharashtra Medical Council', verified: true,
        ratingAverage: '4.9', ratingCount: 192, consultationFee: 450, roomNo: 'Pediatrics 108',
        facility: facBySlug['city-care-hospital'],
        tagline: 'Parent-friendly fever & vaccination guidance without panic',
        telehealthAvailable: true, telehealthFee: 249, followUpIncluded: true, nextVideoMins: 5,
        avgWaitMins: 10, currentWaitMins: 8, servingToken: 4, queueCount: 1, statusMode: 'open',
        emergencyReady: true, distanceKm: 1.4, etaMins: 6, mapCoords: { x: 48, y: 19 }, featured: true,
        vibeTags: [
          { label: 'Judgment-Free', emoji: '🧠', count: 179, percent: 96 },
          { label: 'Explains Clearly', emoji: '✨', count: 171, percent: 95 }
        ]
      }
    ];

    const specialties = [
      { slug: 'general-medicine', name: 'General Physician', summary: 'Fever, cold, infections, fatigue, BP & primary care', category: 'Everyday Care', icon: '🩺' },
      { slug: 'pediatrics', name: 'Pediatrician', summary: 'Child fever, growth checks, vaccines & allergy relief', category: 'Everyday Care', icon: '🧸' },
      { slug: 'ent', name: 'ENT Specialist', summary: 'Ear pain, sinus headache, tonsils & vertigo care', category: 'Everyday Care', icon: '👂' },
      { slug: 'dermatology', name: 'Dermatologist', summary: 'Skin, hair fall, acne flare-ups, rashes & allergies', category: 'Mind & Lifestyle', icon: '✨' },
      { slug: 'mental-health', name: 'Psychiatrist & Therapist', summary: 'Anxiety, burnout, sleep issues, ADHD & stress therapy', category: 'Mind & Lifestyle', icon: '🧠' },
      { slug: 'dental', name: 'Dentist', summary: 'Wisdom tooth pain, braces, cleanings & painless RCT', category: 'Dental & Vision', icon: '🦷' },
      { slug: 'ophthalmology', name: 'Eye Specialist', summary: 'Screen fatigue, blurry vision, dry eyes & specs check', category: 'Dental & Vision', icon: '👁️' },
      { slug: 'gynecology', name: "Women's Health (OB-GYN)", summary: 'PCOS, cycle care, UTI relief & judgment-free consults', category: 'Specialists', icon: '💜' },
      { slug: 'orthopedics', name: 'Orthopedic & Sports', summary: 'Backache, gym injuries, knee pain & posture recovery', category: 'Specialists', icon: '🦴' },
      { slug: 'cardiology', name: 'Cardiologist', summary: 'Palpitations, chest checkups, ECG & cholesterol care', category: 'Specialists', icon: '🫀' }
    ];

    const pharmacies = [
      {
        name: 'Apollo & Phoenix 24/7 Meds', slug: 'phoenix-24x7-meds',
        address: 'Shop 4, Main Saket Crossing, Meerut', locality: 'Saket', city: 'Meerut',
        phone: '+91 98119 44101', open24x7: true, openNow: true, hoursLabel: 'Open 24 Hours',
        homeDelivery: true, deliveryMins: 18, distanceKm: 0.6, etaMins: 3, rating: 4.9,
        stockTags: ['Cold-Chain Insulin', 'Emergency OTC', 'Pediatric Syrups', 'Generic Alternates'],
        mapCoords: { x: 46, y: 48 }
      },
      {
        name: 'CarePlus Night Chemist', slug: 'careplus-night-chemist',
        address: 'Near City Care Hospital Gate 2, Saket', locality: 'Saket', city: 'Meerut',
        phone: '+91 98119 44102', open24x7: true, openNow: true, hoursLabel: 'Open 24 Hours',
        homeDelivery: true, deliveryMins: 22, distanceKm: 1.3, etaMins: 5, rating: 4.8,
        stockTags: ['IV & First Aid', 'Rx Verification', 'BP/Sugar Strips'],
        mapCoords: { x: 35, y: 34 }
      },
      {
        name: 'HealthFirst Shastri Nagar Pharmacy', slug: 'healthfirst-shastri-nagar',
        address: 'A-12, Central Market, Shastri Nagar', locality: 'Shastri Nagar', city: 'Meerut',
        phone: '+91 98119 44103', open24x7: false, openNow: true, hoursLabel: 'Open till 11:30 PM',
        homeDelivery: true, deliveryMins: 25, distanceKm: 2.0, etaMins: 8, rating: 4.7,
        stockTags: ['Dermatology Topicals', 'Dental Care', 'Fast Home Delivery'],
        mapCoords: { x: 64, y: 60 }
      },
      {
        name: 'Metro LifeSaver 24x7 Dispensary', slug: 'metro-lifesaver-24x7',
        address: 'NH-58 Medical Wing, Ganga Nagar', locality: 'Ganga Nagar', city: 'Meerut',
        phone: '+91 98119 44104', open24x7: true, openNow: true, hoursLabel: 'Open 24 Hours',
        homeDelivery: false, deliveryMins: 0, distanceKm: 3.3, etaMins: 10, rating: 4.8,
        stockTags: ['Critical Care', 'Cardiac Meds', 'Surgical Supplies'],
        mapCoords: { x: 76, y: 31 }
      }
    ];

    const bookings = [
      {
        id: 'bk-live-14',
        tokenNo: 14,
        status: 'confirmed',
        visitMode: 'in_clinic',
        appointmentDate: todayISO(0),
        timeSlot: '11:30 AM',
        feeSnapshot: 500,
        paymentMethod: 'clinic',
        patientSnapshot: { name: 'Aarav Sharma', phone: '+91 98110 12345', relation: 'Self' },
        reason: 'Sudden acne flare-up & barrier check',
        doctorSlug: 'dr-aanya-mehta',
        notifyWhatsApp: true,
        notifyPush: true,
        notifySMS: false,
        pushedBackCount: 0,
        reviewed: false,
        source: 'online'
      },
      {
        id: 'bk-past-09',
        tokenNo: 9,
        status: 'completed',
        visitMode: 'video',
        appointmentDate: todayISO(-6),
        timeSlot: '06:15 PM',
        feeSnapshot: 249,
        paymentMethod: 'online',
        patientSnapshot: { name: 'Aarav Sharma', phone: '+91 98110 12345', relation: 'Self' },
        reason: 'Seasonal viral fever & throat soreness',
        doctorSlug: 'dr-rohan-kapoor',
        notifyWhatsApp: true,
        notifyPush: true,
        notifySMS: false,
        pushedBackCount: 0,
        reviewed: true,
        source: 'online'
      },
      { id: 'bk-q-11', tokenNo: 11, status: 'in_consultation', visitMode: 'in_clinic', appointmentDate: todayISO(0), timeSlot: '11:00 AM', feeSnapshot: 500, patientSnapshot: { name: 'Riya Chauhan', phone: '+91 98100 5511' }, reason: 'Hair fall follow-up', doctorSlug: 'dr-aanya-mehta', source: 'online' },
      { id: 'bk-q-12', tokenNo: 12, status: 'checked_in', visitMode: 'in_clinic', appointmentDate: todayISO(0), timeSlot: '11:15 AM', feeSnapshot: 500, patientSnapshot: { name: 'Karan Arora', phone: '+91 98100 5512' }, reason: 'Dry scalp & rash', doctorSlug: 'dr-aanya-mehta', source: 'walk_in' },
      { id: 'bk-q-13', tokenNo: 13, status: 'confirmed', visitMode: 'in_clinic', appointmentDate: todayISO(0), timeSlot: '11:25 AM', feeSnapshot: 500, patientSnapshot: { name: 'Neha Bansal', phone: '+91 98100 5513' }, reason: 'Sunscreen sensitivity check', doctorSlug: 'dr-aanya-mehta', source: 'online' }
    ];

    const reviews = [
      { id: 'rev-1', doctorSlug: 'dr-aanya-mehta', author: 'Ananya S.', rating: 5, comment: 'Explained a clear 3-step routine with zero expensive add-ons.', vibeTags: ['Explains Clearly', 'No Pushy Upsells', 'On-Time'], waitAccuracy: 'shorter', waitReportedMins: 7 },
      { id: 'rev-2', doctorSlug: 'dr-aanya-mehta', author: 'Kshitij R.', rating: 5, comment: 'Walked in right on token call. Super friendly clinic vibe.', vibeTags: ['Judgment-Free', 'Explains Clearly', 'Clean Clinic'], waitAccuracy: 'exact', waitReportedMins: 10 },
      { id: 'rev-3', doctorSlug: 'dr-kavya-nair', author: 'Anonymous Verified Patient', rating: 5, comment: 'Felt genuinely heard and never rushed.', vibeTags: ['Judgment-Free', 'Explains Clearly', 'On-Time'], waitAccuracy: 'exact', waitReportedMins: 6 },
      { id: 'rev-4', doctorSlug: 'dr-rohan-kapoor', author: 'Aarav S.', rating: 5, comment: 'Fast evening check and honest fever recovery advice.', vibeTags: ['Fair Fees', 'Explains Clearly', 'Clean Clinic'], waitAccuracy: 'exact', waitReportedMins: 12 }
    ];

    const records = [
      { _id: 'rec-1', title: 'Evening Fever & Throat Recovery Rx', category: 'prescription', doctorName: 'Dr. Rohan Kapoor', facilityName: 'Evening Care Clinic', recordDate: todayISO(-6), fileType: 'PDF', notes: 'Paracetamol SOS, warm saline gargles x3/day, hydration 3L. Follow-up free within 5 days.' },
      { _id: 'rec-2', title: 'Complete Blood Count (CBC) + Vitamin D Panel', category: 'lab_report', doctorName: 'MedVault Pathology', facilityName: 'MedVault Precision Diagnostics', recordDate: todayISO(-14), fileType: 'PDF', notes: 'Hb 14.2 g/dL, Vitamin D 26 ng/mL (mildly low), WBC normal.' },
      { _id: 'rec-3', title: 'Skin Consultation Receipt — #WMD-4092', category: 'bill', doctorName: 'Dr. Aanya Mehta', facilityName: 'City Care Hospital', recordDate: todayISO(-28), fileType: 'PDF', notes: '₹500 Paid via UPI • Eligible for corporate reimbursement.' }
    ];

    const saved = [
      { doctorId: 'doc-aanya', listName: 'Skin & Dental' },
      { doctorId: 'doc-rohan', listName: 'My Regulars' },
      { doctorId: 'doc-kavya', listName: 'My Regulars' },
      { doctorId: 'doc-meera', listName: 'Family' }
    ];

    const holidays = [
      { _id: 'hol-1', title: 'Republic Day Morning Break', startDate: '2027-01-26', endDate: '2027-01-26', mode: 'reduced_hours', note: 'Evening walk-in open 4 PM – 8 PM only' }
    ];

    const partners = [
      {
        clinicName: 'ClearSkin & Wellness Studio', clinicType: 'clinic', ownerName: 'Dr. Simran Bedi',
        email: 'simran@clearskin.in', phone: '+91 98118 90011', registrationNumber: 'UPMC-2026-9918',
        city: 'Meerut', address: '44 Boundary Road, Saket, Meerut', status: 'under_verification',
        trackingCode: 'WMD-PARTNER-2041'
      }
    ];

    const user = {
      id: 'preview-user',
      name: 'Aarav Sharma',
      email: 'patient@whereismydoc.test',
      phone: '+91 98110 12345',
      role: 'patient',
      city: 'Meerut',
      familyMembers: [
        { name: 'Sunita Sharma (Mom)', relation: 'Mother', age: 52, gender: 'female' },
        { name: 'Raghav Sharma (Brother)', relation: 'Brother', age: 19, gender: 'male' }
      ],
      preferences: { theme: 'light', alertChannel: 'whatsapp' }
    };

    global.__wmdPreviewStore = { doctors, facilities, specialties, pharmacies, bookings, reviews, records, saved, holidays, partners, user };
  }
  return global.__wmdPreviewStore;
}

function isCityFilterActive(city) {
  return Boolean(city) && !['all', 'nearby', 'live gps', 'gps live'].includes(String(city).toLowerCase().trim());
}

function redactDoctorQueue(doc, isAuthenticated) {
  if (!doc || isAuthenticated) {
    return doc ? { ...doc, liveQueueHidden: false } : doc;
  }
  const { servingToken, queueCount, currentWaitMins, ...safe } = doc;
  return { ...safe, liveQueueHidden: true };
}

function getPreviewGuestKey(req, res) {
  let gk = req.cookies?.wmd_guest || req.headers['x-guest-key'];
  if (!gk && res) {
    gk = 'g_' + crypto.randomBytes(8).toString('hex');
    const isSecure = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.VERCEL);
    res.cookie('wmd_guest', gk, { maxAge: 30 * 86400000, httpOnly: false, sameSite: 'lax', secure: isSecure, path: '/' });
  }
  return gk || null;
}

function canAccessPreviewBooking(u, gk, b) {
  if (!b) return false;
  if (u && ['doctor', 'solo_doctor', 'facility_admin', 'receptionist', 'admin'].includes(u.role)) {
    return true;
  }
  if (u) {
    if (b.userEmail && b.userEmail === u.email) return true;
    if (u.email === 'patient@whereismydoc.test' && !b.userEmail && String(b.patientSnapshot?.name || '').includes('Aarav')) {
      return true;
    }
  }
  if (!b.userEmail && gk && b.guestKey && b.guestKey === gk) {
    return true;
  }
  return false;
}

function filterDoctors(store, query = {}) {
  let list = [...store.doctors];
  if (query.ids) {
    const set = new Set(String(query.ids).split(',').map((s) => s.trim()).filter(Boolean));
    list = list.filter((d) => set.has(d.id) || set.has(d.slug));
  }
  if (query.q) {
    const q = String(query.q).toLowerCase().trim();
    list = list.filter((d) => [d.name, d.specialty, d.bio, d.tagline, d.facility?.name, ...(d.vibeTags || []).map((v) => v.label)].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)));
  }
  if (query.specialty && query.specialty !== 'all') {
    const sp = String(query.specialty).toLowerCase();
    list = list.filter((d) => d.specialtySlug === sp || d.specialty.toLowerCase().includes(sp));
  }
  if (isCityFilterActive(query.city)) {
    const ck = String(query.city).toLowerCase().trim();
    list = list.filter((d) => String(d.facility?.city || '').toLowerCase().includes(ck));
  }
  if (query.gender && query.gender !== 'any') list = list.filter((d) => d.gender === query.gender);
  if (query.language && query.language !== 'any') list = list.filter((d) => d.languages.includes(query.language));
  if (query.maxFee) list = list.filter((d) => d.consultationFee <= Number(query.maxFee));
  if (query.radiusKm) list = list.filter((d) => d.distanceKm <= Number(query.radiusKm));
  if (query.openNow === 'true') list = list.filter((d) => d.statusMode === 'open');
  if (query.telehealth === 'true' || query.mode === 'video') list = list.filter((d) => d.telehealthAvailable);
  if (query.under300 === 'true') list = list.filter((d) => d.telehealthAvailable && d.telehealthFee <= 300);
  if (query.followUpIncluded === 'true') list = list.filter((d) => d.followUpIncluded);
  if (query.vibe) list = list.filter((d) => d.vibeTags.some((t) => t.label.toLowerCase().includes(String(query.vibe).toLowerCase())));

  const sort = query.sort || 'wait';
  if (sort === 'wait') list.sort((a, b) => a.currentWaitMins - b.currentWaitMins);
  else if (sort === 'distance') list.sort((a, b) => a.distanceKm - b.distanceKm);
  else if (sort === 'fee') list.sort((a, b) => a.consultationFee - b.consultationFee);
  else if (sort === 'rating') list.sort((a, b) => Number(b.ratingAverage) - Number(a.ratingAverage));
  return list;
}

function buildBookingView(store, b) {
  const doc = store.doctors.find((d) => d.slug === b.doctorSlug || d.id === b.doctorId) || store.doctors[0];
  const aheadCount = b.status === 'in_consultation' ? 0 : Math.max(1, (b.tokenNo || 14) - doc.servingToken);
  const estWaitMins = b.status === 'completed' || b.status === 'cancelled' ? 0 : Math.max(2, aheadCount * 4 + (b.pushedBackCount || 0) * 5);
  const travelMins = doc.etaMins || 6;
  const leaveInMins = Math.max(0, estWaitMins - travelMins);
  let stepIndex = 1;
  if (b.status === 'in_consultation' || b.status === 'completed') stepIndex = 3;
  else if (b.status === 'checked_in' || leaveInMins <= 5) stepIndex = 2;

  return {
    ...b,
    servingToken: doc.servingToken,
    aheadCount,
    estWaitMins,
    travelMins,
    leaveInMins,
    stepIndex,
    qrPayload: `WMD|BOOKING:${b.id}|TOKEN:${b.tokenNo}|DATE:${b.appointmentDate}`,
    doctor: doc,
    facility: doc.facility
  };
}

function getDemoUsers(store) {
  return {
    'patient@whereismydoc.test': store.user,
    'receptionist@whereismydoc.test': {
      id: 'preview-receptionist',
      name: 'Priya Nair (Front Desk)',
      email: 'receptionist@whereismydoc.test',
      phone: '+91 98110 22222',
      role: 'receptionist',
      facilityId: 'fac-city-care',
      city: 'Meerut',
      familyMembers: [],
      preferences: { theme: 'light', alertChannel: 'whatsapp' }
    },
    'doctor@whereismydoc.test': {
      id: 'preview-doctor',
      name: 'Dr. Aanya Mehta',
      email: 'doctor@whereismydoc.test',
      phone: '+91 98110 33333',
      role: 'doctor',
      facilityId: 'fac-city-care',
      city: 'Meerut',
      familyMembers: [],
      preferences: { theme: 'light', alertChannel: 'whatsapp' }
    },
    'solo@whereismydoc.test': {
      id: 'preview-solo',
      name: 'Dr. Rohan Kapoor',
      email: 'solo@whereismydoc.test',
      phone: '+91 98110 44444',
      role: 'solo_doctor',
      facilityId: 'fac-evening-care',
      city: 'Meerut',
      familyMembers: [],
      preferences: { theme: 'light', alertChannel: 'whatsapp' }
    },
    'admin@whereismydoc.test': {
      id: 'preview-admin',
      name: 'Platform Admin',
      email: 'admin@whereismydoc.test',
      phone: '+91 98110 55555',
      role: 'admin',
      city: 'Meerut',
      familyMembers: [],
      preferences: { theme: 'light', alertChannel: 'whatsapp' }
    }
  };
}

function resolvePreviewUser(req, store) {
  const cookieEmail = req.cookies?.wmd_preview_user;
  if (!cookieEmail) return null;
  if (cookieEmail === 'logged_out') return null;
  const users = getDemoUsers(store);
  if (users[cookieEmail]) return users[cookieEmail];
  if (store.registeredUsers && store.registeredUsers[cookieEmail]) {
    return store.registeredUsers[cookieEmail];
  }
  return { ...store.user, email: cookieEmail };
}

function setPreviewCookie(res, req, email) {
  const isSecure = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.VERCEL);
  res.cookie('wmd_preview_user', email, {
    httpOnly: false,
    sameSite: 'lax',
    secure: isSecure,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

router.get('/health', (_req, res) => res.json({ status: 'ok', mode: 'preview', database: 'in-memory-preview' }));

router.get('/auth/me', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  if (!u) {
    return res.json({
      authenticated: false,
      user: null,
      previewMode: true
    });
  }
  res.json({
    authenticated: true,
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    city: u.city,
    pincode: u.pincode || null,
    role: u.role,
    preferences: u.preferences || {},
    facilities: u.facilityId ? [s.facilities.find((f) => f.id === u.facilityId)].filter(Boolean) : [],
    user: u,
    previewMode: true
  });
});

router.patch('/auth/me', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s) || s.user;
  if (req.body?.name) u.name = String(req.body.name).trim();
  if (req.body?.city) u.city = String(req.body.city).trim();
  if (req.body?.pincode && isValidIndianPincode(req.body.pincode)) u.pincode = String(req.body.pincode).trim();
  if (req.body?.preferences) u.preferences = { ...(u.preferences || {}), ...req.body.preferences };
  res.json({ ...u, user: u, previewMode: true });
});

router.post('/auth/login', (_req, res) => {
  return res.status(503).json({
    error: 'Database is not configured for authentication. Connect MONGODB_URI in environment variables.'
  });
});

router.post('/auth/register', async (req, res) => {
  const s = getStore();
  const { name = 'New Patient', email, phone = '+91 98110 99999', city: rawCity, pincode: rawPincode } = req.body || {};
  const loc = await resolveRegistrationLocation({ city: rawCity, pincode: rawPincode });
  if (loc.error) {
    return res.status(400).json({ message: loc.error, error: loc.error });
  }
  const cleanEmail = String(email || `user_${Date.now()}@whereismydoc.test`).trim().toLowerCase();
  if (!s.registeredUsers) s.registeredUsers = {};
  const newUser = {
    id: 'preview-' + Date.now(),
    name: String(name).trim(),
    email: cleanEmail,
    phone: String(phone).trim(),
    role: 'patient',
    city: loc.city,
    ...(loc.pincode ? { pincode: loc.pincode } : {}),
    familyMembers: [],
    preferences: { theme: 'light', alertChannel: 'whatsapp' }
  };
  s.registeredUsers[cleanEmail] = newUser;
  setPreviewCookie(res, req, cleanEmail);
  res.status(201).json({ requiresOtp: false, role: newUser.role, user: newUser, previewMode: true });
});

router.post('/auth/otp/request', (_req, res) => {
  res.status(501).json({ ok: false, error: 'OTP delivery is not configured yet.' });
});

router.post('/auth/otp/verify', (req, res) => {
  const s = getStore();
  const u = s.user;
  setPreviewCookie(res, req, u.email);
  res.json({ user: u, previewMode: true });
});

router.all('/auth/logout', (req, res) => {
  const isSecure = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.VERCEL);
  res.clearCookie('wmd_preview_user', { sameSite: 'lax', secure: isSecure, path: '/' });
  res.clearCookie('wimd_session', { httpOnly: true, sameSite: 'lax', secure: isSecure, path: '/' });
  res.clearCookie('wmd_auth', { sameSite: 'lax', secure: isSecure, path: '/' });
  if (req.method === 'GET' && req.query.next && String(req.query.next).startsWith('/')) {
    return res.redirect(String(req.query.next));
  }
  res.json({ ok: true, previewMode: true });
});

router.get('/wmd/bootstrap', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  const gk = req.cookies?.wmd_guest || req.headers['x-guest-key'] || null;
  const active = s.bookings.find((b) => ['confirmed', 'checked_in', 'in_consultation'].includes(b.status) && canAccessPreviewBooking(u, gk, b)) || null;
  const doc = active ? (s.doctors.find((d) => d.slug === active.doctorSlug) || s.doctors[0]) : null;
  res.json({
    user: u,
    activeQueue: active && doc ? { bookingId: active.id, tokenNo: active.tokenNo, servingToken: doc.servingToken, doctorName: doc.name, facilityName: doc.facility.name, timeSlot: active.timeSlot, waitMins: doc.currentWaitMins } : null,
    cities: [{ name: 'Meerut' }, { name: 'Delhi NCR' }, { name: 'Bengaluru' }, { name: 'Mumbai' }]
  });
});

router.get('/wmd/geocode', async (req, res) => {
  const coords = parseCoords(req.query);
  if (!coords) {
    return res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
  }
  const result = await reverseGeocodeCoords(coords);
  res.json(result);
});

router.get('/wmd/pincode/:pincode', async (req, res) => {
  const pin = String(req.params.pincode || '').trim();
  if (!isValidIndianPincode(pin)) {
    return res.status(400).json({ error: 'Enter a valid 6-digit Indian PIN code (e.g. 250001).' });
  }
  const result = await lookupIndianPincode(pin);
  if (!result) {
    return res.status(404).json({ error: 'Could not detect city for this PIN code. Check the digits or tap Auto-Detect.' });
  }
  res.json(result);
});

router.get('/wmd/doctors', (req, res) => {
  const s = getStore();
  const isAuthed = Boolean(resolvePreviewUser(req, s));
  const list = filterDoctors(s, req.query).map((d) => redactDoctorQueue(d, isAuthed));
  res.json({ doctors: list, count: list.length, liveQueueHidden: !isAuthed });
});

router.get('/wmd/doctors/:idOrSlug', (req, res) => {
  const s = getStore();
  const isAuthed = Boolean(resolvePreviewUser(req, s));
  const d = s.doctors.find((x) => x.slug === req.params.idOrSlug || x.id === req.params.idOrSlug);
  if (!d) return res.status(404).json({ error: 'Doctor not found' });
  const slots = {
    today: ['11:45 AM', '12:15 PM', '12:45 PM', '02:00 PM', '04:30 PM', '05:15 PM', '06:00 PM', '07:15 PM'].map((t) => ({ time: t, date: todayISO(0), available: true })),
    tomorrow: ['09:30 AM', '10:15 AM', '11:00 AM', '12:30 PM', '05:00 PM'].map((t) => ({ time: t, date: todayISO(1), available: true }))
  };
  const reviews = s.reviews.filter((r) => r.doctorSlug === d.slug);
  const isSaved = s.saved.some((x) => x.doctorId === d.id);
  res.json({ doctor: redactDoctorQueue(d, isAuthed), slots, reviews, isSaved });
});

router.get('/wmd/specialties', (_req, res) => {
  const s = getStore();
  const specialties = s.specialties.map((sp) => {
    const matched = s.doctors.filter((d) => d.specialtySlug === sp.slug);
    const avgFee = matched.length ? Math.round(matched.reduce((a, d) => a + d.consultationFee, 0) / matched.length) : 500;
    return { ...sp, avgFee, doctorCount: matched.length, openCount: matched.filter((d) => d.statusMode === 'open').length };
  });
  res.json({ specialties });
});

router.get('/wmd/specialties/:slug', (req, res) => {
  const s = getStore();
  const isAuthed = Boolean(resolvePreviewUser(req, s));
  const sp = s.specialties.find((x) => x.slug === req.params.slug);
  if (!sp) return res.status(404).json({ error: 'Specialty not found' });
  const rawDoctors = filterDoctors(s, { specialty: sp.slug, sort: req.query.sort || 'wait' });
  const avgFee = rawDoctors.length ? Math.round(rawDoctors.reduce((a, d) => a + d.consultationFee, 0) / rawDoctors.length) : 500;
  const fastestWait = isAuthed
    ? (rawDoctors.length ? Math.min(...rawDoctors.map((d) => d.currentWaitMins)) : 12)
    : null;
  res.json({
    specialty: { ...sp, avgFee, fastestWait, liveQueueHidden: !isAuthed },
    doctors: rawDoctors.map((d) => redactDoctorQueue(d, isAuthed))
  });
});

router.post('/wmd/symptoms/match', (req, res) => {
  const s = getStore();
  const { query = '', duration = '1-3 days', severity = 'mild', bodyArea = '' } = req.body || {};
  const combined = `${query} ${bodyArea}`.toLowerCase();
  const redFlags = ['chest pain', 'difficulty breathing', 'shortness of breath', 'unconscious', 'heavy bleeding', 'stroke', 'seizure', 'accident'];
  if (severity === 'emergency' || redFlags.some((f) => combined.includes(f))) {
    return res.json({
      emergencyAlert: true,
      headline: 'These symptoms may need immediate in-person ER evaluation',
      guidance: 'Please call 112 or head to the nearest 24/7 Emergency department right away instead of waiting for a routine clinic slot.',
      hospitals: s.facilities.filter((f) => f.emergency24x7),
      doctors: []
    });
  }
  const rules = [
    { keys: ['acne', 'pimple', 'skin', 'rash', 'hair', 'scalp', 'eczema'], slug: 'dermatology', title: 'Dermatologist', reason: 'Skin breakouts, rashes & scalp flare-ups are best evaluated visually by a skin specialist.' },
    { keys: ['anxiety', 'stress', 'burnout', 'sleep', 'insomnia', 'panic', 'mental'], slug: 'mental-health', title: 'Psychiatrist & Therapist', reason: 'Safe, confidential mental wellness guidance for anxiety, sleep disruption & burnout recovery.' },
    { keys: ['tooth', 'wisdom', 'gum', 'jaw', 'cavity', 'dental'], slug: 'dental', title: 'Dentist', reason: 'Tooth sensitivity, swelling & wisdom tooth pain need targeted dental exam.' },
    { keys: ['eye', 'vision', 'blurry', 'dry eyes', 'screen'], slug: 'ophthalmology', title: 'Eye Specialist', reason: 'Vision strain, eye dryness & power checks happen fastest with an ophthalmologist.' },
    { keys: ['period', 'pcos', 'cramps', 'uti', 'cycle', 'women'], slug: 'gynecology', title: "Women's Health Specialist (OB-GYN)", reason: 'Cycle irregularities, cramps & UTI symptoms need calm, judgment-free OB-GYN care.' },
    { keys: ['knee', 'back', 'neck', 'shoulder', 'ankle', 'sprain', 'joint'], slug: 'orthopedics', title: 'Orthopedic & Sports Doctor', reason: 'Joint stiffness, sports sprains & posture recovery recover fastest with structured ortho guidance.' },
    { keys: ['headache', 'migraine', 'sinus', 'ear', 'throat', 'tonsil', 'vertigo'], slug: 'ent', title: 'ENT Specialist', reason: 'Sinus pressure, throbbing headaches around cheekbones & ear blockages match ENT care.' },
    { keys: ['fever', 'cold', 'flu', 'cough', 'viral', 'weak', 'stomach'], slug: 'general-medicine', title: 'General Physician', reason: 'Fast viral triage, temperature assessment & recovery prescriptions happen fastest here.' }
  ];
  const matched = rules.find((r) => r.keys.some((k) => combined.includes(k))) || rules[rules.length - 1];
  const isAuthed = Boolean(resolvePreviewUser(req, s));
  const doctors = filterDoctors(s, { specialty: matched.slug, sort: 'wait' });
  res.json({
    emergencyAlert: false,
    recommendedSpecialtySlug: matched.slug,
    recommendedTitle: matched.title,
    headline: `Looks like you need a ${matched.title}`,
    reason: matched.reason,
    triageSummary: { duration, severity },
    careTips: ['Prefer an open same-day queue slot or quick Video triage today.', 'Carry recent medications or photos of flare-ups if applicable.'],
    doctors: doctors.slice(0, 4).map((d) => redactDoctorQueue(d, isAuthed))
  });
});

router.get('/wmd/facilities', (req, res) => {
  const s = getStore();
  const isAuthed = Boolean(resolvePreviewUser(req, s));
  let list = s.facilities.map((f) => ({
    ...f,
    doctors: s.doctors.filter((d) => d.facility.id === f.id).map((d) => redactDoctorQueue(d, isAuthed))
  }));
  if (req.query.category && req.query.category !== 'all') list = list.filter((f) => f.category === req.query.category);
  if (isCityFilterActive(req.query.city)) {
    const ck = String(req.query.city).toLowerCase().trim();
    list = list.filter((f) => String(f.city || '').toLowerCase().includes(ck));
  }
  if (req.query.emergencyOnly === 'true') list = list.filter((f) => f.emergency24x7 || f.category === 'hospital' || f.emergencyWaitMins > 0);
  if (req.query.homeCollection === 'true') list = list.filter((f) => f.labHomeCollection);
  res.json({ facilities: list });
});

router.get('/wmd/facilities/:idOrSlug', (req, res) => {
  const s = getStore();
  const isAuthed = Boolean(resolvePreviewUser(req, s));
  const fac = s.facilities.find((f) => f.slug === req.params.idOrSlug || f.id === req.params.idOrSlug);
  if (!fac) return res.status(404).json({ error: 'Clinic not found' });
  res.json({
    facility: fac,
    doctors: s.doctors.filter((d) => d.facility.id === fac.id).map((d) => redactDoctorQueue(d, isAuthed))
  });
});

router.get('/wmd/pharmacies', (req, res) => {
  let list = [...getStore().pharmacies];
  if (req.query.openNow === 'true') list = list.filter((p) => p.openNow);
  if (isCityFilterActive(req.query.city)) {
    const ck = String(req.query.city).toLowerCase().trim();
    list = list.filter((p) => String(p.city || '').toLowerCase().includes(ck));
  }
  if (req.query.open24x7 === 'true') list = list.filter((p) => p.open24x7);
  if (req.query.deliveryOnly === 'true') list = list.filter((p) => p.homeDelivery);
  res.json({ pharmacies: list });
});

router.post('/wmd/bookings', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  if (!u) {
    return res.status(401).json({
      error: 'Please sign in to book an appointment.',
      requiresAuth: true
    });
  }
  const { doctorId, visitMode = 'in_clinic', appointmentDate = todayISO(0), timeSlot = 'Live Queue', patientName, patientPhone, relation = 'Self', reason = '', paymentMethod = 'clinic' } = req.body || {};
  const doc = s.doctors.find((d) => d.id === doctorId || d.slug === doctorId) || s.doctors[0];
  const tokenNo = Math.max(doc.servingToken + doc.queueCount + 1, 15);
  doc.queueCount += 1;
  const booking = {
    id: 'bk-' + crypto.randomBytes(4).toString('hex'),
    tokenNo,
    status: 'confirmed',
    visitMode,
    appointmentDate,
    timeSlot: visitMode === 'live_queue' ? 'Live Queue (Instant)' : timeSlot,
    feeSnapshot: visitMode === 'video' ? doc.telehealthFee : doc.consultationFee,
    paymentMethod: visitMode === 'video' ? 'online' : paymentMethod,
    patientSnapshot: { name: patientName || u.name || 'Patient', phone: patientPhone || u.phone || '', relation },
    reason,
    doctorSlug: doc.slug,
    userEmail: u.email,
    guestKey: null,
    notifyWhatsApp: true,
    notifyPush: true,
    notifySMS: false,
    pushedBackCount: 0,
    videoRoomCode: visitMode === 'video' ? `WMD-VID-${tokenNo}` : ''
  };
  s.bookings.unshift(booking);
  res.status(201).json({ booking: buildBookingView(s, booking) });
});

function resolveScopedBooking(req, s, allowStaff = true) {
  const u = resolvePreviewUser(req, s);
  if (!u) return { unauthenticated: true };
  const gk = req.cookies?.wmd_guest || req.headers['x-guest-key'] || null;
  if (req.params.id === 'active') {
    const b = s.bookings.find((x) => ['confirmed', 'checked_in', 'in_consultation'].includes(x.status) && canAccessPreviewBooking(u, gk, x));
    return b ? { booking: b } : { notFound: true };
  }
  const b = s.bookings.find((x) => x.id === req.params.id);
  if (!b) return { notFound: true };
  const ok = allowStaff ? canAccessPreviewBooking(u, gk, b) : (b.userEmail === u.email || (u.email === 'patient@whereismydoc.test' && !b.userEmail && String(b.patientSnapshot?.name || '').includes('Aarav')));
  if (!ok && !canAccessPreviewBooking(u, gk, b)) return { forbidden: true };
  return { booking: b };
}

router.get('/wmd/bookings/:id', (req, res) => {
  const s = getStore();
  const r = resolveScopedBooking(req, s);
  if (r.unauthenticated) return res.status(401).json({ error: 'Please sign in to view this booking.', requiresAuth: true });
  if (r.notFound) return res.status(404).json({ error: 'Booking not found' });
  if (r.forbidden) return res.status(403).json({ error: 'Sign in or open from your booking browser to view this ticket.' });
  res.json({ booking: buildBookingView(s, r.booking) });
});

router.get('/wmd/bookings/:id/track', (req, res) => {
  const s = getStore();
  const r = resolveScopedBooking(req, s);
  if (r.unauthenticated) return res.status(401).json({ error: 'Please sign in to view the live queue.', requiresAuth: true });
  if (r.notFound) return res.status(404).json({ error: 'Tracking ticket not found' });
  if (r.forbidden) return res.status(403).json({ error: 'Sign in or open from your booking browser to track this ticket.' });
  res.json({ tracking: buildBookingView(s, r.booking) });
});

router.post('/wmd/bookings/:id/action', (req, res) => {
  const s = getStore();
  const r = resolveScopedBooking(req, s);
  if (r.unauthenticated) return res.status(401).json({ error: 'Please sign in to manage your queue booking.', requiresAuth: true });
  if (r.notFound) return res.status(404).json({ error: 'Booking not found' });
  if (r.forbidden) return res.status(403).json({ error: 'Sign in or open from your booking browser to modify this booking.' });
  const b = r.booking;
  const { action, notifyWhatsApp, notifyPush, notifySMS, timeSlot } = req.body || {};
  if (action === 'push_back_one_slot') { b.tokenNo += 1; b.pushedBackCount = (b.pushedBackCount || 0) + 1; }
  else if (action === 'cancel') b.status = 'cancelled';
  else if (action === 'reschedule' && timeSlot) b.timeSlot = timeSlot;
  else if (action === 'toggle_alerts') {
    if (typeof notifyWhatsApp === 'boolean') b.notifyWhatsApp = notifyWhatsApp;
    if (typeof notifyPush === 'boolean') b.notifyPush = notifyPush;
    if (typeof notifySMS === 'boolean') b.notifySMS = notifySMS;
  }
  res.json({ ok: true, tracking: buildBookingView(s, b) });
});

router.post('/wmd/reviews', (req, res) => {
  const s = getStore();
  const { doctorId, rating = 5, waitAccuracy = 'exact', waitReportedMins = 10, vibeTags = [], comment = '', anonymous = false } = req.body || {};
  const doc = s.doctors.find((d) => d.id === doctorId || d.slug === doctorId) || s.doctors[0];
  s.reviews.unshift({ id: 'rev-' + Date.now(), doctorSlug: doc.slug, author: anonymous ? 'Anonymous Verified Patient' : 'Aarav S.', rating, comment, vibeTags, waitAccuracy, waitReportedMins });
  res.status(201).json({ ok: true, doctorSlug: doc.slug });
});

router.get('/wmd/dashboard', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  if (!u) return res.status(401).json({ error: 'Sign in required.' });
  const appointments = s.bookings
    .filter((b) => canAccessPreviewBooking(u, null, b) || b.userEmail === u.email)
    .map((b) => {
      const d = s.doctors.find((x) => x.slug === b.doctorSlug) || s.doctors[0];
      return { ...b, doctorId: d.id, doctorSlug: d.slug, doctorName: d.name, specialty: d.specialty, doctorPhoto: d.photo, facilityName: d.facility.name, servingToken: d.servingToken, currentWaitMins: d.currentWaitMins };
    });
  const spotlight = appointments.find((a) => ['confirmed', 'checked_in', 'in_consultation'].includes(a.status)) || null;
  const savedDoctors = s.saved.map((item) => {
    const d = s.doctors.find((x) => x.id === item.doctorId);
    return d ? { ...d, listName: item.listName } : null;
  }).filter(Boolean);
  res.json({ isAuthenticated: true, user: u, spotlight, appointments, savedDoctors, records: s.records });
});

router.post('/wmd/saved', (req, res) => {
  const s = getStore();
  const { doctorId, listName = 'My Regulars', action = 'toggle' } = req.body || {};
  const doc = s.doctors.find((d) => d.id === doctorId || d.slug === doctorId);
  if (!doc) return res.status(404).json({ error: 'Doctor not found' });
  const idx = s.saved.findIndex((x) => x.doctorId === doc.id);
  if (action === 'remove' || (action === 'toggle' && idx >= 0)) {
    if (idx >= 0) s.saved.splice(idx, 1);
    return res.json({ saved: false });
  }
  s.saved.push({ doctorId: doc.id, listName });
  res.json({ saved: true, listName });
});

router.get('/wmd/records', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  if (!u) return res.status(401).json({ error: 'Sign in required.' });
  let list = [...s.records];
  if (req.query.category && req.query.category !== 'all') list = list.filter((r) => r.category === req.query.category);
  res.json({ records: list });
});

router.post('/wmd/records', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  if (!u) return res.status(401).json({ error: 'Sign in required.' });
  const { title = 'Uploaded Record', category = 'prescription', doctorName = 'Self-Uploaded', recordDate = todayISO(0), notes = '' } = req.body || {};
  const rec = { _id: 'rec-' + Date.now(), title, category, doctorName, facilityName: 'Personal Vault', recordDate, fileType: 'PDF', notes };
  s.records.unshift(rec);
  res.status(201).json({ record: rec });
});

router.post('/wmd/records/:id/share', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  if (!u) return res.status(401).json({ error: 'Sign in required.' });
  const rec = s.records.find((r) => r._id === req.params.id);
  if (!rec) return res.status(404).json({ error: 'Record not found' });
  const token = crypto.randomBytes(6).toString('hex');
  rec.shareToken = token;
  rec.shareExpiresAt = new Date(Date.now() + 86400000);
  res.json({ shareUrl: `/api/wmd/records/shared/${token}`, expiresAt: rec.shareExpiresAt });
});

router.get('/wmd/records/shared/:token', (req, res) => {
  const rec = getStore().records.find((r) => r.shareToken === req.params.token);
  if (!rec || (rec.shareExpiresAt && new Date(rec.shareExpiresAt).getTime() < Date.now())) {
    return res.status(404).json({ error: 'Share link expired or invalid' });
  }
  res.json({ sharedRecord: { title: rec.title, category: rec.category, doctorName: rec.doctorName, facilityName: rec.facilityName, recordDate: rec.recordDate, notes: rec.notes, expiresAt: rec.shareExpiresAt } });
});

router.delete('/wmd/records/:id', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  if (!u) return res.status(401).json({ error: 'Sign in required.' });
  s.records = s.records.filter((r) => r._id !== req.params.id);
  res.json({ ok: true });
});

router.post('/wmd/user/preferences', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  if (!u) return res.json({ ok: true, guestSaved: true });
  const { name, phone, city, theme, alertChannel, familyMember, removeFamilyName } = req.body || {};
  if (name) u.name = name;
  if (phone) u.phone = phone;
  if (city) u.city = city;
  if (theme || alertChannel) u.preferences = { ...(u.preferences || {}), ...(theme ? { theme } : {}), ...(alertChannel ? { alertChannel } : {}) };
  if (familyMember?.name) u.familyMembers = [...(u.familyMembers || []), familyMember];
  if (removeFamilyName) u.familyMembers = (u.familyMembers || []).filter((f) => f.name !== removeFamilyName);
  res.json({ ok: true, user: u });
});

router.post('/wmd/auth/otp-request', (_req, res) => res.status(501).json({ ok: false, error: 'OTP delivery is not configured yet.' }));

router.post('/wmd/partners/apply', (req, res) => {
  const s = getStore();
  const code = 'WMD-PARTNER-' + Math.floor(1000 + Math.random() * 9000);
  const app = { ...req.body, status: 'under_verification', trackingCode: code };
  s.partners.unshift(app);
  res.status(201).json({ application: app });
});

router.get('/wmd/partners/status/:code', (req, res) => {
  const app = getStore().partners.find((p) => p.trackingCode === req.params.code);
  if (!app) return res.status(404).json({ error: 'Application tracking code not found' });
  res.json({ application: app });
});

router.use('/wmd/clinic', (req, res, next) => {
  const u = resolvePreviewUser(req, getStore());
  if (!u) return res.status(401).json({ error: 'Sign in required.' });
  if (!['doctor', 'solo_doctor', 'facility_admin', 'receptionist', 'admin'].includes(u.role)) {
    return res.status(403).json({ error: 'Clinic staff access required.' });
  }
  next();
});

router.get('/wmd/clinic/queue', (req, res) => {
  const s = getStore();
  const slug = req.query.doctorSlug || 'dr-aanya-mehta';
  const doc = s.doctors.find((d) => d.slug === slug || d.id === slug) || s.doctors[0];
  const queue = s.bookings
    .filter((b) => b.doctorSlug === doc.slug)
    .sort((a, b) => (a.tokenNo || 0) - (b.tokenNo || 0))
    .map((q) => ({ id: q.id, tokenNo: q.tokenNo, patientName: q.patientSnapshot.name, reason: q.reason, timeSlot: q.timeSlot, source: q.source || 'online', status: q.status }));
  res.json({
    doctors: s.doctors.map((d) => ({ id: d.id, slug: d.slug, name: d.name, specialty: d.specialty })),
    doctor: doc,
    queue,
    holidays: s.holidays,
    analytics: { patientsSeenWeek: 128, waitAccuracyPercent: 94, noShowDropPercent: 63, avgConsultMins: 9, vibeBreakdown: doc.vibeTags }
  });
});

router.post('/wmd/clinic/queue/next', (req, res) => {
  const s = getStore();
  const doc = s.doctors.find((d) => d.id === req.body?.doctorId || d.slug === req.body?.doctorId) || s.doctors[0];
  s.bookings.filter((b) => b.doctorSlug === doc.slug && b.status === 'in_consultation').forEach((b) => { b.status = 'completed'; });
  const next = s.bookings.filter((b) => b.doctorSlug === doc.slug && ['checked_in', 'confirmed'].includes(b.status)).sort((a, b) => a.tokenNo - b.tokenNo)[0];
  if (next) { next.status = 'in_consultation'; doc.servingToken = next.tokenNo; } else { doc.servingToken += 1; }
  doc.queueCount = s.bookings.filter((b) => b.doctorSlug === doc.slug && ['checked_in', 'confirmed'].includes(b.status)).length;
  res.json({ ok: true, servingToken: doc.servingToken, queueCount: doc.queueCount });
});

router.post('/wmd/clinic/queue/walkin', (req, res) => {
  const s = getStore();
  const doc = s.doctors.find((d) => d.id === req.body?.doctorId) || s.doctors[0];
  const tokenNo = doc.servingToken + s.bookings.filter((b) => b.doctorSlug === doc.slug).length + 1;
  s.bookings.push({ id: 'bk-wi-' + Date.now(), tokenNo, status: 'checked_in', visitMode: 'in_clinic', appointmentDate: todayISO(0), timeSlot: 'Walk-In', feeSnapshot: doc.consultationFee, patientSnapshot: { name: req.body?.patientName || 'Walk-In Patient', phone: req.body?.patientPhone || '' }, reason: 'Walk-In', doctorSlug: doc.slug, source: 'walk_in' });
  doc.queueCount += 1;
  res.status(201).json({ ok: true, tokenNo });
});

router.post('/wmd/clinic/queue/checkin', (req, res) => {
  const s = getStore();
  const doc = req.body?.doctorId
    ? s.doctors.find((d) => d.id === req.body.doctorId || d.slug === req.body.doctorId)
    : null;
  const b = s.bookings.find((x) => x.tokenNo === Number(req.body?.tokenNo) && (!doc || x.doctorSlug === doc.slug));
  if (!b) return res.status(404).json({ error: 'Token not found' });
  b.status = 'checked_in';
  res.json({ ok: true, tokenNo: b.tokenNo, patientName: b.patientSnapshot.name });
});

router.post('/wmd/clinic/status', (req, res) => {
  const s = getStore();
  const doc = s.doctors.find((d) => d.id === req.body?.doctorId) || s.doctors[0];
  doc.statusMode = req.body?.statusMode || 'open';
  res.json({ ok: true, statusMode: doc.statusMode });
});

router.post('/wmd/clinic/holidays', (req, res) => {
  const s = getStore();
  const hol = { _id: 'hol-' + Date.now(), ...req.body };
  s.holidays.push(hol);
  res.status(201).json({ holiday: hol });
});

router.delete('/wmd/clinic/holidays/:id', (req, res) => {
  const s = getStore();
  s.holidays = s.holidays.filter((h) => h._id !== req.params.id);
  res.json({ ok: true });
});

// LEGACY REST API COMPATIBILITY ROUTES (PREVENT UNCONFIGURED MONGOOSE FALL-THROUGH ON VERCEL)
router.get('/users/family-members', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s) || s.user;
  res.json({ familyMembers: u.familyMembers || [] });
});

router.post('/users/family-members', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s) || s.user;
  const { name, relation = 'Family', age, gender } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Name is required' });
  u.familyMembers = [...(u.familyMembers || []), { name: String(name).trim(), relation, age: age ? Number(age) : undefined, gender }];
  res.status(201).json({ familyMembers: u.familyMembers });
});

router.delete('/users/family-members/:index', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s) || s.user;
  const idx = Number(req.params.index);
  if (!Number.isNaN(idx) && u.familyMembers && idx >= 0 && idx < u.familyMembers.length) {
    u.familyMembers.splice(idx, 1);
  }
  res.json({ familyMembers: u.familyMembers || [] });
});

router.get('/search/suggestions', (req, res) => {
  const s = getStore();
  const q = String(req.query.q || '').toLowerCase().trim();
  const suggestions = [
    ...s.doctors.map((d) => ({ type: 'doctor', label: d.name, sublabel: d.specialty, slug: d.slug })),
    ...s.specialties.map((sp) => ({ type: 'specialty', label: sp.name, slug: sp.slug })),
    ...s.facilities.map((f) => ({ type: 'facility', label: f.name, sublabel: f.locality, slug: f.slug }))
  ].filter((item) => !q || `${item.label} ${item.sublabel || ''}`.toLowerCase().includes(q));
  res.json({ suggestions: suggestions.slice(0, 10) });
});

router.get('/search', (req, res) => {
  const s = getStore();
  const isAuthed = Boolean(resolvePreviewUser(req, s));
  const doctors = filterDoctors(s, req.query).map((d) => redactDoctorQueue(d, isAuthed));
  const q = String(req.query.q || '').toLowerCase().trim();
  const facilities = s.facilities.filter((f) => !q || `${f.name} ${f.locality} ${f.city}`.toLowerCase().includes(q));
  res.json({
    doctors,
    facilities,
    specialties: s.specialties,
    cities: ['Meerut', 'Delhi NCR', 'Bengaluru', 'Mumbai'],
    count: doctors.length
  });
});

router.get('/doctors', (req, res) => {
  const s = getStore();
  const isAuthed = Boolean(resolvePreviewUser(req, s));
  const list = filterDoctors(s, req.query).map((d) => redactDoctorQueue(d, isAuthed));
  res.json({ doctors: list, count: list.length });
});

router.get('/doctors/:id', (req, res) => {
  const s = getStore();
  const isAuthed = Boolean(resolvePreviewUser(req, s));
  const d = s.doctors.find((x) => x.id === req.params.id || x.slug === req.params.id);
  if (!d) return res.status(404).json({ error: 'Doctor not found' });
  const reviews = s.reviews.filter((r) => r.doctorSlug === d.slug);
  res.json({ doctor: redactDoctorQueue(d, isAuthed), reviews, slots: ['11:45 AM', '12:15 PM', '02:00 PM', '05:15 PM'] });
});

router.get('/facilities/meta/specialties', (_req, res) => {
  const s = getStore();
  res.json({ specialties: s.specialties, cities: [{ name: 'Meerut' }, { name: 'Delhi NCR' }, { name: 'Bengaluru' }, { name: 'Mumbai' }] });
});

router.get('/facilities', (req, res) => {
  const s = getStore();
  const isAuthed = Boolean(resolvePreviewUser(req, s));
  let list = s.facilities.map((f) => ({
    ...f,
    departments: f.type === 'hospital' ? ['Dermatology', 'General Medicine', 'Cardiology', 'Emergency & Trauma'] : [],
    doctors: s.doctors.filter((d) => d.facility.id === f.id).map((d) => redactDoctorQueue(d, isAuthed))
  }));
  if (req.query.type) list = list.filter((f) => f.type === req.query.type || f.category === req.query.type);
  res.json({ facilities: list });
});

router.get('/facilities/:id', (req, res) => {
  const s = getStore();
  const isAuthed = Boolean(resolvePreviewUser(req, s));
  const f = s.facilities.find((x) => x.id === req.params.id || x.slug === req.params.id);
  if (!f) return res.status(404).json({ error: 'Facility not found' });
  res.json({
    facility: {
      ...f,
      departments: f.type === 'hospital' ? ['Dermatology', 'General Medicine', 'Cardiology', 'Emergency & Trauma'] : []
    },
    doctors: s.doctors.filter((d) => d.facility.id === f.id).map((d) => redactDoctorQueue(d, isAuthed))
  });
});

router.get('/appointments', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  if (!u) return res.status(401).json({ message: 'Sign in required.' });
  res.json({ appointments: s.bookings.filter((b) => canAccessPreviewBooking(u, null, b)).map((b) => buildBookingView(s, b)) });
});

router.get('/appointments/my', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  if (!u) return res.status(401).json({ message: 'Sign in required.' });
  res.json({ appointments: s.bookings.filter((b) => canAccessPreviewBooking(u, null, b)).map((b) => buildBookingView(s, b)) });
});

router.post('/appointments/hold', (req, res) => {
  const s = getStore();
  if (!resolvePreviewUser(req, s)) {
    return res.status(401).json({ error: 'Please sign in to book an appointment.', requiresAuth: true });
  }
  res.status(201).json({
    holdId: 'hold-' + crypto.randomBytes(4).toString('hex'),
    expiresAt: new Date(Date.now() + 7 * 60 * 1000).toISOString(),
    previewMode: true,
    ...(req.body || {})
  });
});

router.post('/appointments', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  if (!u) {
    return res.status(401).json({ error: 'Please sign in to book an appointment.', requiresAuth: true });
  }
  const doc = s.doctors.find((d) => d.id === req.body?.doctorId || d.slug === req.body?.doctorId) || s.doctors[0];
  const tokenNo = Math.max(doc.servingToken + doc.queueCount + 1, 15);
  doc.queueCount += 1;
  const b = {
    id: 'bk-' + crypto.randomBytes(4).toString('hex'),
    tokenNo,
    status: 'confirmed',
    visitMode: req.body?.visitMode || 'in_clinic',
    appointmentDate: req.body?.appointmentDate || todayISO(0),
    timeSlot: req.body?.timeSlot || '12:15 PM',
    feeSnapshot: doc.consultationFee,
    paymentMethod: req.body?.paymentMethod || 'clinic',
    patientSnapshot: { name: req.body?.patientName || u.name, phone: req.body?.patientPhone || u.phone, relation: 'Self' },
    reason: req.body?.reason || 'Consultation',
    doctorSlug: doc.slug,
    userEmail: u.email,
    source: req.body?.source || 'online'
  };
  s.bookings.unshift(b);
  res.status(201).json({ appointment: buildBookingView(s, b) });
});

router.patch('/appointments/:id/status', (req, res) => {
  const s = getStore();
  const b = s.bookings.find((x) => x.id === req.params.id);
  if (!b) return res.status(404).json({ error: 'Appointment not found' });
  b.status = req.body?.status || b.status;
  res.json({ appointment: buildBookingView(s, b) });
});

router.post('/appointments/:id/cancel', (req, res) => {
  const s = getStore();
  const b = s.bookings.find((x) => x.id === req.params.id);
  if (!b) return res.status(404).json({ error: 'Appointment not found' });
  b.status = 'cancelled';
  res.json({ ok: true, appointment: buildBookingView(s, b) });
});

router.get('/reviews', (req, res) => {
  const s = getStore();
  const list = req.query.doctorSlug ? s.reviews.filter((r) => r.doctorSlug === req.query.doctorSlug) : s.reviews;
  res.json({ reviews: list });
});

router.post('/reviews', (req, res) => {
  const s = getStore();
  const { doctorId, doctorSlug, rating = 5, comment = '', vibeTags = [] } = req.body || {};
  const doc = s.doctors.find((d) => d.id === doctorId || d.slug === (doctorSlug || doctorId)) || s.doctors[0];
  const rev = { id: 'rev-' + Date.now(), doctorSlug: doc.slug, author: s.user.name, rating, comment, vibeTags, status: 'visible' };
  s.reviews.unshift(rev);
  res.status(201).json({ review: rev });
});

router.get('/facilities/:facilityId/dashboard', (req, res) => {
  const s = getStore();
  const fac = s.facilities.find((f) => f.id === req.params.facilityId || f.slug === req.params.facilityId) || s.facilities[0];
  res.json({
    facility: fac,
    totalDoctors: s.doctors.filter((d) => d.facility.id === fac.id).length,
    todayAppointments: s.bookings.length,
    activeQueueCount: s.bookings.filter((b) => ['confirmed', 'checked_in', 'in_consultation'].includes(b.status)).length,
    alerts: [`Live token desk ready at ${fac.name}`]
  });
});

router.get('/facilities/:facilityId/queue', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  if (!u || !['doctor', 'solo_doctor', 'facility_admin', 'receptionist', 'admin'].includes(u.role)) {
    return res.status(u ? 403 : 401).json({ message: u ? 'Clinic staff access required.' : 'Sign in required.' });
  }
  const appts = [...s.bookings].sort((a, b) => (a.tokenNo || 0) - (b.tokenNo || 0)).map((b) => buildBookingView(s, b));
  res.json({ appointments: appts });
});

router.get('/doctors/me/dashboard', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  if (!u || !['doctor', 'solo_doctor', 'admin'].includes(u.role)) {
    return res.status(u ? 403 : 401).json({ message: u ? 'Doctor access required.' : 'Sign in required.' });
  }
  res.json({
    todayPatients: s.bookings.length,
    pendingAppointments: s.bookings.filter((b) => b.status === 'confirmed').length,
    nextToken: s.doctors[0].servingToken,
    averageRating: Number(s.doctors[0].ratingAverage),
    upcoming: s.bookings.filter((b) => b.status === 'confirmed').map((b) => buildBookingView(s, b))
  });
});

router.get('/doctors/me/queue', (req, res) => {
  const s = getStore();
  const u = resolvePreviewUser(req, s);
  if (!u || !['doctor', 'solo_doctor', 'admin'].includes(u.role)) {
    return res.status(u ? 403 : 401).json({ message: u ? 'Doctor access required.' : 'Sign in required.' });
  }
  res.json({ appointments: [...s.bookings].sort((a, b) => (a.tokenNo || 0) - (b.tokenNo || 0)).map((b) => buildBookingView(s, b)) });
});

router.get('/doctors/me/stats', (_req, res) => {
  const s = getStore();
  res.json({
    totalConsultations: 128,
    completed: 124,
    cancelled: 4,
    completionRate: 97,
    averageRating: Number(s.doctors[0].ratingAverage),
    ratingCount: s.doctors[0].ratingCount,
    reviews: s.reviews
  });
});

router.patch('/appointments/token-control', (req, res) => {
  const s = getStore();
  const action = req.body?.action || 'next';
  if (action === 'next') s.doctors[0].servingToken += 1;
  if (action === 'pause') s.doctors[0].statusMode = 'break';
  if (action === 'resume') s.doctors[0].statusMode = 'open';
  res.json({ status: action === 'pause' ? 'paused' : action === 'resume' ? 'open' : 'next' });
});

router.post('/appointments/walk-in', (req, res) => {
  const s = getStore();
  const doc = s.doctors[0];
  const tokenNo = Math.max(doc.servingToken + s.bookings.length + 1, 15);
  const b = {
    id: 'bk-wi-' + Date.now(),
    tokenNo,
    status: 'checked_in',
    visitMode: 'in_clinic',
    appointmentDate: req.body?.date || todayISO(0),
    timeSlot: req.body?.slot || 'Walk-in',
    feeSnapshot: doc.consultationFee,
    patientSnapshot: { name: req.body?.name || req.body?.patientName || 'Walk-in Patient', phone: req.body?.phone || '+91 98100 00000', relation: 'Self' },
    reason: req.body?.reason || req.body?.symptoms || 'Walk-In Consultation',
    doctorSlug: doc.slug,
    source: 'walk_in'
  };
  s.bookings.push(b);
  res.status(201).json({ appointment: buildBookingView(s, b) });
});

function ensureAdminState(s) {
  if (!s.adminState) {
    const slugify = (v) => String(v || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    s.adminState = {
      symptoms: [
        { id: 'sym-1', name: 'Fever & Chills', keywords: ['fever', 'temperature', 'cold', 'flu'], specialtyName: 'General Physician', active: true },
        { id: 'sym-2', name: 'Acne & Skin Rash', keywords: ['acne', 'rash', 'itching', 'hair fall'], specialtyName: 'Dermatologist', active: true },
        { id: 'sym-3', name: 'Knee & Back Pain', keywords: ['knee', 'backache', 'joint', 'sprain'], specialtyName: 'Orthopedic & Sports', active: true },
        { id: 'sym-4', name: 'Anxiety & Poor Sleep', keywords: ['anxiety', 'stress', 'insomnia', 'burnout'], specialtyName: 'Psychiatrist & Therapist', active: true }
      ],
      cities: [
        { id: 'city-1', name: 'Meerut', state: 'Uttar Pradesh', localities: ['Saket', 'Shastri Nagar', 'Civil Lines', 'Kanker Khera'], active: true },
        { id: 'city-2', name: 'Delhi NCR', state: 'Delhi', localities: ['Hauz Khas', 'Indirapuram', 'Sector 18 Noida', 'Gurgaon DLF'], active: true },
        { id: 'city-3', name: 'Bengaluru', state: 'Karnataka', localities: ['Indiranagar', 'Koramangala', 'HSR Layout'], active: true },
        { id: 'city-4', name: 'Mumbai', state: 'Maharashtra', localities: ['Bandra West', 'Andheri', 'Powai'], active: true }
      ],
      pendingDoctors: [
        {
          id: 'ver-doc-1', name: 'Dr. Neha Singh', email: 'neha.singh@example.in', phone: '+91 98112 34001',
          specialty: 'Dermatology', city: 'Meerut', licenseNumber: 'MCI-29481',
          issuingCouncil: 'Uttar Pradesh Medical Council', degrees: ['MBBS', 'MD Dermatology'],
          experienceYears: 9, status: 'pending', verified: false,
          licenseDocument: 'neha-singh-license.pdf', duplicateAlert: 'Possible duplicate: 92% address match with Shanti Clinic.', note: ''
        },
        {
          id: 'ver-doc-2', name: 'Dr. Omar Khan', email: 'omar.khan@example.in', phone: '+91 98112 34002',
          specialty: 'Cardiology', city: 'Noida', licenseNumber: 'DMC-77412',
          issuingCouncil: 'Delhi Medical Council', degrees: ['MBBS', 'DM Cardiology'],
          experienceYears: 11, status: 'pending', verified: false,
          licenseDocument: 'omar-khan-certificate.pdf', duplicateAlert: '', note: ''
        },
        {
          id: 'ver-doc-3', name: 'Dr. Priya Kulkarni', email: 'priya.k@example.in', phone: '+91 98112 34003',
          specialty: 'Pediatrics', city: 'Pune', licenseNumber: 'MMC-51209',
          issuingCouncil: 'Maharashtra Medical Council', degrees: ['MBBS', 'DCH'],
          experienceYears: 7, status: 'reupload', verified: false,
          licenseDocument: 'priya-k-blurry-scan.pdf', duplicateAlert: '', note: 'Requested clearer medical registration scan.'
        }
      ],
      pendingFacilities: (s.partners || []).map((p, idx) => ({
        id: `ver-fac-${idx + 1}`, name: p.clinicName, type: p.clinicType || 'clinic',
        ownerName: p.ownerName, email: p.email, phone: p.phone, city: p.city || 'Meerut',
        address: p.address, registrationNumber: p.registrationNumber || 'REG-PENDING',
        status: 'pending', verified: false, verificationDocuments: [`${slugify(p.clinicName)}-reg.pdf`], note: ''
      })).concat([
        {
          id: 'ver-fac-reupload-1', name: 'WellSpring Clinic', type: 'clinic',
          ownerName: 'Dr. Vivek Joshi', email: 'desk@wellspring.in', phone: '+91 98119 55110',
          city: 'Delhi NCR', address: '18 Green Park Main, Delhi', registrationNumber: 'DL-CLN-40219',
          status: 'reupload', verified: false, verificationDocuments: ['wellspring-fire-noc.pdf'], note: 'Re-uploaded updated clinic certificate.'
        }
      ]),
      patients: [
        { id: 'pat-1', name: 'Aarav Sharma', email: 'patient@whereismydoc.test', phone: '+91 98110 12345', city: 'Meerut', status: 'active', role: 'patient' },
        { id: 'pat-2', name: 'Ananya Sen', email: 'ananya.sen@example.in', phone: '+91 98110 66210', city: 'Meerut', status: 'active', role: 'patient' },
        { id: 'pat-3', name: 'Kshitij Rao', email: 'kshitij.rao@example.in', phone: '+91 98110 88123', city: 'Delhi NCR', status: 'active', role: 'patient' },
        { id: 'pat-4', name: 'Rohit Bansal', email: 'rohit.b@example.in', phone: '+91 98110 99311', city: 'Meerut', status: 'suspended', role: 'patient' }
      ],
      reviews: (s.reviews || []).map((r, i) => ({
        id: r.id || `rev-${i + 1}`,
        appointmentId: `WMD-${8420 + i}`,
        doctorName: (s.doctors.find((d) => d.slug === r.doctorSlug)?.name) || 'Dr. Aanya Mehta',
        patientName: r.author || 'Verified Patient',
        rating: r.rating || 5,
        comment: r.comment || '',
        doctorReply: i === 0 ? 'Thank you for your feedback. We are reviewing queue timings.' : '',
        tags: r.vibeTags || [],
        status: i === 0 ? 'flagged' : 'visible',
        reportReason: i === 0 ? 'Incorrect wait-time claim reported by clinic' : '',
        warned: false,
        createdAt: todayISO(-i * 2)
      })).concat([
        {
          id: 'rev-flagged-2', appointmentId: 'WMD-8499', doctorName: 'Dr. Rohan Kapoor',
          patientName: 'Sandeep M.', rating: 2, comment: 'Promotion spam link removed during review.',
          doctorReply: '', tags: [], status: 'flagged', reportReason: 'Suspected promotional spam',
          warned: false, createdAt: todayISO(-1)
        },
        {
          id: 'rev-hidden-1', appointmentId: 'WMD-8311', doctorName: 'Dr. Meera Iyer',
          patientName: 'Guest #19', rating: 1, comment: 'Duplicate test review submitted twice.',
          doctorReply: '', tags: [], status: 'hidden', reportReason: 'Duplicate submission',
          warned: true, createdAt: todayISO(-5)
        }
      ]),
      duplicates: [
        {
          id: 'dup-1', reason: '92% address match across submitted clinic and active listing',
          address: 'Sector 12, Meerut', items: ['Shanti Clinic (clinic)', 'Dr. Neha Singh (pending doctor)'], status: 'open'
        }
      ],
      activity: [
        { type: 'doctor', title: 'New doctor registered: Dr. Neha Singh', detail: 'Dermatology • Meerut', time: todayISO(0) },
        { type: 'facility', title: 'Verification re-upload: WellSpring Clinic', detail: 'Delhi NCR', time: todayISO(-1) },
        { type: 'review', title: 'Review flagged for moderation', detail: 'Appointment #WMD-8420', time: todayISO(-1) }
      ]
    };
    s.specialties = s.specialties.map((sp, i) => ({
      ...sp, id: sp.id || `spec-${i + 1}`, active: sp.active !== false
    }));
    s.doctors = s.doctors.map((d) => ({ ...d, status: d.status || 'active', verified: d.verified !== false }));
    s.facilities = s.facilities.map((f) => ({ ...f, status: f.status || 'active', verified: f.verified !== false, featured: Boolean(f.featured) }));
  }
  return s.adminState;
}

function logAdminActivity(a, type, title, detail) {
  a.activity.unshift({ type, title, detail, time: new Date().toISOString() });
  if (a.activity.length > 20) a.activity.length = 20;
}

router.use('/admin', (req, res, next) => {
  const u = resolvePreviewUser(req, getStore());
  if (!u) return res.status(401).json({ message: 'Sign in required.' });
  if (u.role !== 'admin') return res.status(403).json({ message: 'Admin access required.' });
  next();
});

router.get('/admin/dashboard', (_req, res) => {
  const s = getStore();
  const a = ensureAdminState(s);
  const pendingVerifications =
    a.pendingDoctors.filter((d) => d.status === 'pending' || d.status === 'reupload').length +
    a.pendingFacilities.filter((f) => f.status === 'pending' || f.status === 'reupload').length;
  const specCounts = {};
  for (const d of s.doctors) {
    const k = d.specialty || 'General Medicine';
    specCounts[k] = (specCounts[k] || 0) + 1;
  }
  const totalDocs = Math.max(1, s.doctors.length);
  const topSpecialties = Object.entries(specCounts)
    .sort((x, y) => y[1] - x[1])
    .slice(0, 5)
    .map(([name, count]) => ({ name, count, percent: Math.round((count / totalDocs) * 100) }));
  const dailyBookings = [
    { day: 'Mon', count: 48 }, { day: 'Tue', count: 61 }, { day: 'Wed', count: 73 },
    { day: 'Thu', count: 68 }, { day: 'Fri', count: 92 }, { day: 'Sat', count: 84 },
    { day: 'Sun', count: Math.max(12, s.bookings.length * 6) }
  ];
  res.json({
    totalPatients: a.patients.length,
    verifiedDoctors: s.doctors.filter((d) => d.verified !== false).length,
    verifiedFacilities: s.facilities.filter((f) => f.verified !== false).length,
    todayAppointments: s.bookings.length,
    pendingVerifications,
    totalReviews: a.reviews.length,
    flaggedReviews: a.reviews.filter((r) => r.status === 'flagged').length,
    dailyBookings,
    topSpecialties,
    recentActivity: a.activity.slice(0, 8),
    previewMode: true
  });
});

router.get('/admin/verifications', (req, res) => {
  const s = getStore();
  const a = ensureAdminState(s);
  const status = String(req.query.status || 'pending').toLowerCase();
  const match = (item) => status === 'all' ? true : (status === 'rejected' ? item.status === 'rejected' || item.status === 'suspended' : item.status === status);
  res.json({
    doctors: a.pendingDoctors.filter(match),
    facilities: a.pendingFacilities.filter(match),
    counts: {
      pendingDoctors: a.pendingDoctors.filter((d) => d.status === 'pending').length,
      pendingFacilities: a.pendingFacilities.filter((f) => f.status === 'pending').length,
      reupload: a.pendingDoctors.filter((d) => d.status === 'reupload').length + a.pendingFacilities.filter((f) => f.status === 'reupload').length,
      rejected: a.pendingDoctors.filter((d) => d.status === 'rejected' || d.status === 'suspended').length + a.pendingFacilities.filter((f) => f.status === 'rejected' || f.status === 'suspended').length
    }
  });
});

router.patch('/admin/verifications/:kind/:id/:action', (req, res) => {
  const s = getStore();
  const a = ensureAdminState(s);
  const { kind, id, action } = req.params;
  const list = kind === 'doctor' ? a.pendingDoctors : kind === 'facility' ? a.pendingFacilities : null;
  if (!list) return res.status(400).json({ message: 'Unknown verification type.' });
  const item = list.find((x) => x.id === id);
  if (!item) return res.status(404).json({ message: 'Verification item not found.' });
  const note = String(req.body?.note || '').trim();
  if (action === 'approve') {
    item.status = 'approved';
    item.verified = true;
    item.note = note || 'Approved and published.';
    if (kind === 'doctor' && !s.doctors.some((d) => d.name === item.name)) {
      s.doctors.push({
        id: item.id, slug: String(item.name).toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        name: item.name, email: item.email, specialty: item.specialty, specialtySlug: String(item.specialty || '').toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        licenseNumber: item.licenseNumber, degrees: item.degrees || ['MBBS'], experienceYears: item.experienceYears || 5,
        consultationFee: 500, ratingAverage: 4.8, ratingCount: 0, status: 'active', verified: true,
        facility: { id: 'fac-city-care', name: 'City Care Hospital', city: item.city || 'Meerut' }
      });
    } else if (kind === 'facility' && !s.facilities.some((f) => f.name === item.name)) {
      s.facilities.push({
        id: item.id, name: item.name, type: item.type || 'clinic', address: item.address || item.city,
        city: item.city || 'Meerut', phone: item.phone || '', status: 'active', verified: true, featured: false
      });
    }
    logAdminActivity(a, kind, `Approved & published: ${item.name}`, `${kind} • ${item.city || 'Meerut'}`);
  } else if (action === 'reject') {
    item.status = 'rejected';
    item.verified = false;
    item.note = note || 'Application rejected.';
    logAdminActivity(a, kind, `Rejected verification: ${item.name}`, item.note);
  } else {
    item.status = 'reupload';
    item.verified = false;
    item.note = note || 'Requested clearer supporting document.';
    logAdminActivity(a, kind, `Requested re-upload: ${item.name}`, item.note);
  }
  res.json({ ok: true, action, item });
});

router.get('/admin/catalog/:kind', (req, res) => {
  const s = getStore();
  const a = ensureAdminState(s);
  const { kind } = req.params;
  if (kind === 'specialties') {
    return res.json(s.specialties.map((sp) => ({
      ...sp,
      id: sp.id || sp.slug,
      doctorCount: s.doctors.filter((d) => String(d.specialtySlug || d.specialty || '').toLowerCase().includes(String(sp.slug || sp.name || '').toLowerCase())).length
    })));
  }
  if (kind === 'symptoms') return res.json(a.symptoms);
  if (kind === 'cities') return res.json(a.cities);
  res.status(404).json({ message: 'Catalog not found.' });
});

router.post('/admin/catalog/:kind', (req, res) => {
  const s = getStore();
  const a = ensureAdminState(s);
  const { kind } = req.params;
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ message: 'Name is required.' });
  const slug = String(req.body?.slug || name).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (kind === 'specialties') {
    const item = { id: `spec-${Date.now()}`, slug, name, summary: req.body?.summary || '', icon: req.body?.icon || '🩺', category: req.body?.category || 'General', active: req.body?.active !== false };
    s.specialties.push(item);
    logAdminActivity(a, 'catalog', `Added specialty: ${name}`, slug);
    return res.status(201).json(item);
  }
  if (kind === 'symptoms') {
    const kw = Array.isArray(req.body?.keywords) ? req.body.keywords : String(req.body?.keywords || '').split(',').map((x) => x.trim()).filter(Boolean);
    const item = { id: `sym-${Date.now()}`, name, keywords: kw, specialtyName: req.body?.specialtyName || 'General Physician', active: req.body?.active !== false };
    a.symptoms.push(item);
    logAdminActivity(a, 'catalog', `Added symptom: ${name}`, item.specialtyName);
    return res.status(201).json(item);
  }
  if (kind === 'cities') {
    const locs = Array.isArray(req.body?.localities) ? req.body.localities : String(req.body?.localities || '').split(',').map((x) => x.trim()).filter(Boolean);
    const item = { id: `city-${Date.now()}`, name, state: req.body?.state || 'India', localities: locs, active: req.body?.active !== false };
    a.cities.push(item);
    logAdminActivity(a, 'catalog', `Added city: ${name}`, item.state);
    return res.status(201).json(item);
  }
  res.status(404).json({ message: 'Catalog not found.' });
});

router.patch('/admin/catalog/:kind/:id', (req, res) => {
  const s = getStore();
  const a = ensureAdminState(s);
  const { kind, id } = req.params;
  const list = kind === 'specialties' ? s.specialties : kind === 'symptoms' ? a.symptoms : kind === 'cities' ? a.cities : null;
  if (!list) return res.status(404).json({ message: 'Catalog not found.' });
  const item = list.find((x) => x.id === id || x.slug === id);
  if (!item) return res.status(404).json({ message: 'Catalog item not found.' });
  Object.assign(item, req.body || {});
  res.json(item);
});

router.delete('/admin/catalog/:kind/:id', (req, res) => {
  const s = getStore();
  const a = ensureAdminState(s);
  const { kind, id } = req.params;
  const list = kind === 'specialties' ? s.specialties : kind === 'symptoms' ? a.symptoms : kind === 'cities' ? a.cities : null;
  if (!list) return res.status(404).json({ message: 'Catalog not found.' });
  const idx = list.findIndex((x) => x.id === id || x.slug === id);
  if (idx < 0) return res.status(404).json({ message: 'Catalog item not found.' });
  list.splice(idx, 1);
  res.json({ ok: true, deleted: true, id });
});

router.get('/admin/listings', (_req, res) => {
  const s = getStore();
  const a = ensureAdminState(s);
  res.json({
    doctors: s.doctors.map((d) => ({
      id: d.id, name: d.name, email: d.email || `${d.slug}@whereismydoc.test`,
      specialty: d.specialty, facilityCount: 1, status: d.status || 'active',
      verified: d.verified !== false, licenseNumber: d.licenseNumber || 'VERIFIED',
      experienceYears: d.experienceYears || 8, city: d.facility?.city || 'Meerut'
    })),
    facilities: s.facilities.map((f) => ({
      id: f.id, name: f.name, type: f.type || 'clinic', address: f.address || '',
      city: f.city || 'Meerut', phone: f.phone || '', status: f.status || 'active',
      verified: f.verified !== false, featured: Boolean(f.featured)
    })),
    users: a.patients,
    duplicates: a.duplicates
  });
});

router.patch('/admin/listings/:kind/:id/status', (req, res) => {
  const s = getStore();
  const a = ensureAdminState(s);
  const { kind, id } = req.params;
  const list = kind === 'doctor' ? s.doctors : kind === 'facility' ? s.facilities : kind === 'user' ? a.patients : null;
  if (!list) return res.status(400).json({ message: 'Unknown listing type.' });
  const item = list.find((x) => x.id === id || x.slug === id);
  if (!item) return res.status(404).json({ message: 'Record not found.' });
  const nextStatus = String(req.body?.status || 'active');
  if (!['active', 'suspended', 'pending'].includes(nextStatus)) return res.status(400).json({ message: 'Invalid status.' });
  item.status = nextStatus;
  logAdminActivity(a, kind, `Set ${kind} status to ${nextStatus}: ${item.name}`, id);
  res.json({ ok: true, id: item.id, status: item.status });
});

router.patch('/admin/facilities/:id/feature', (req, res) => {
  const s = getStore();
  ensureAdminState(s);
  const fac = s.facilities.find((x) => x.id === req.params.id);
  if (!fac) return res.status(404).json({ message: 'Facility not found.' });
  fac.featured = Boolean(req.body?.featured);
  res.json(fac);
});

router.get('/admin/reviews', (req, res) => {
  const s = getStore();
  const a = ensureAdminState(s);
  const status = String(req.query.status || 'all').toLowerCase();
  const list = status === 'all' ? a.reviews : a.reviews.filter((r) => r.status === status);
  res.json(list);
});

router.patch('/admin/reviews/:id/moderate', (req, res) => {
  const s = getStore();
  const a = ensureAdminState(s);
  const idx = a.reviews.findIndex((r) => r.id === req.params.id);
  if (idx < 0) return res.status(404).json({ message: 'Review not found.' });
  const action = String(req.body?.action || '').toLowerCase();
  const review = a.reviews[idx];
  if (action === 'delete') {
    a.reviews.splice(idx, 1);
    logAdminActivity(a, 'review', `Deleted review on ${review.doctorName}`, review.appointmentId);
    return res.json({ ok: true, deleted: true, id: req.params.id });
  }
  if (action === 'warn') {
    review.warned = true;
    logAdminActivity(a, 'review', `Warned reviewer ${review.patientName}`, review.appointmentId);
    return res.json({ ok: true, warned: true, id: review.id, message: `Warning sent to ${review.patientName}.` });
  }
  review.status = action === 'hide' ? 'hidden' : 'visible';
  if (review.status === 'visible') review.reportReason = '';
  logAdminActivity(a, 'review', `Moderated review (${review.status})`, `${review.doctorName} • ${review.appointmentId}`);
  res.json({ ok: true, review });
});

router.get('/admin/overview', (_req, res) => {
  const s = getStore();
  const a = ensureAdminState(s);
  res.json({
    counts: {
      doctors: s.doctors.length,
      facilities: s.facilities.length,
      appointments: s.bookings.length,
      reviews: a.reviews.length
    },
    facilities: s.facilities,
    doctors: s.doctors,
    partners: s.partners
  });
});

router.use((_req, res) => {
  res.status(404).json({ error: 'Preview API endpoint not found', previewMode: true });
});

module.exports = router;
