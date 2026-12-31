'use strict';

const express = require('express');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { getJwtSecret } = require('./auth');
const { createRateLimiter } = require('./runtime');
const { MODELS, isGeminiConfigured, generateStructuredJson } = require('../lib/gemini');
const { hasEmergencyRedFlag, detectEmergencyRedFlags } = require('../lib/emergency-guard');
const { searchParseCache, normalizeCacheKey } = require('../lib/ai-cache');
const {
  TRIAGE_SPECIALTY_SLUGS,
  SPECIALTY_LABELS,
  VIBE_TAG_TO_LABEL,
  toDbSpecialtySlug,
  toGeminiJsonSchema,
  SearchFiltersSchema,
  SearchParseInputSchema,
  TriageInputSchema,
  TriageLlmOutputSchema,
  VaultScanOutputSchema
} = require('../lib/ai-schemas');

const router = express.Router();

const AI_DISCLAIMER = 'Informational guidance only — not a medical diagnosis or prescription. Always consult a licensed doctor for clinical advice.';

// Protect AI endpoints from abuse while allowing snappy patient UX
const aiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many AI requests. Please wait a moment and try again.' }
});
router.use(aiLimiter);

const ALLOWED_SCAN_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const ALLOWED_SCAN_EXT_RE = /\.(jpe?g|png|webp|pdf)$/i;
const scanUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const mimeOk = ALLOWED_SCAN_MIMES.has(file.mimetype);
    const extOk = !file.originalname || ALLOWED_SCAN_EXT_RE.test(file.originalname);
    if (mimeOk && extOk) return cb(null, true);
    const err = new Error('Only JPG, PNG, WEBP, or PDF files are supported for AI scanning.');
    err.code = 'INVALID_SCAN_MIME';
    cb(err);
  }
});

// Deterministic rule-based fallback used ONLY when GEMINI_API_KEY is missing or times out on triage
function heuristicTriageFallback(combinedText) {
  const t = String(combinedText || '').toLowerCase();
  const rules = [
    { keys: ['acne', 'pimple', 'skin', 'rash', 'hair', 'scalp', 'eczema', 'itch', 'khujli', 'daane', 'muhase'], slug: 'dermatologist', reason: 'Skin, acne, rash, and scalp concerns are typically evaluated by a Dermatologist.' },
    { keys: ['tooth', 'wisdom', 'gum', 'jaw', 'cavity', 'dental', 'molar', 'daant', 'dadh', 'masood'], slug: 'dentist', reason: 'Tooth, gum, or jaw discomfort is best assessed by a Dentist.' },
    { keys: ['anxiety', 'stress', 'burnout', 'sleep', 'insomnia', 'panic', 'mental', 'overwhelmed', 'neend', 'ghabrahat', 'tension'], slug: 'psychiatrist-therapist', reason: 'Sleep, anxiety, and burnout concerns can be discussed confidentially with a Psychiatrist & Therapist.' },
    { keys: ['eye', 'vision', 'blurry', 'dry eyes', 'screen', 'squint', 'red eye', 'aankh', 'ankhon', 'dhundhla'], slug: 'ophthalmologist', reason: 'Vision strain, redness, or blurry sight are best checked by an Eye Specialist.' },
    { keys: ['period', 'pcos', 'cramps', 'uti', 'cycle', 'pelvic', 'mahwari', 'ladies'], slug: 'gynecologist', reason: 'Cycle, pelvic, and women\'s health concerns are best reviewed by an OB-GYN.' },
    { keys: ['knee', 'back', 'neck', 'shoulder', 'ankle', 'sprain', 'joint', 'muscle', 'sports', 'kamar', 'ghutne', 'moch', 'haddi'], slug: 'orthopedic', reason: 'Joint, muscle, back, or sports injury pain is commonly evaluated by an Orthopedic & Sports specialist.' },
    { keys: ['ear', 'sinus', 'throat', 'tonsil', 'vertigo', 'blocked nose', 'kaan', 'gala', 'naak', 'jukam'], slug: 'ent-specialist', reason: 'Ear, sinus, throat, and nasal blockage symptoms are typically handled by an ENT Specialist.' },
    { keys: ['child', 'baby', 'kid', 'toddler', 'bachha', 'bacche', 'vaccine'], slug: 'pediatrician', reason: 'Children\'s symptoms and vaccinations are best cared for by a Pediatrician.' },
    { keys: ['acidity', 'gas', 'stomach', 'abdomen', 'constipation', 'loose motion', 'diarrhea', 'pet dard', 'pet mein', 'kabz', 'ulti'], slug: 'gastroenterologist', reason: 'Digestive, acidity, or persistent stomach concerns are typically evaluated by a Gastroenterologist or General Physician.' },
    { keys: ['palpitation', 'heartbeat', 'bp', 'blood pressure', 'cholesterol', 'dil ki dhadkan'], slug: 'cardiologist', reason: 'Heart-rate, blood pressure, or cardiac checkups are evaluated by a Cardiologist.' }
  ];
  const matched = rules.find((r) => r.keys.some((k) => t.includes(k)));
  const slug = matched ? matched.slug : 'general-physician';
  const dbSlug = toDbSpecialtySlug(slug);
  return {
    status: 'ready',
    urgency_level: 'routine',
    recommended_specialty_slug: slug,
    db_specialty_slug: dbSlug,
    recommended_specialty_label: SPECIALTY_LABELS[slug],
    plain_english_reason: matched
      ? matched.reason
      : 'A General Physician is a helpful first step to assess broad symptoms and guide any follow-up care.',
    red_flag_warning: null,
    redirect_route: `/specialties/${dbSlug}`,
    disclaimer: AI_DISCLAIMER,
    source: 'fallback'
  };
}

function getAuthenticatedUserId(req) {
  const secret = getJwtSecret();
  const token = req.cookies?.wimd_session || req.cookies?.wmd_auth;
  if (!token || !secret) return null;
  try {
    const decoded = jwt.verify(token, secret);
    return decoded.userId || decoded.id || decoded.sub || decoded._id || null;
  } catch {
    return null;
  }
}

// 1. Smart Search Query-to-Filter Parser
router.post('/search-parse', async (req, res) => {
  const parsedInput = SearchParseInputSchema.safeParse(req.body || {});
  if (!parsedInput.success) {
    return res.status(400).json({
      error: 'Please enter a valid search query.',
      fallback_query: '',
      filters: null
    });
  }

  const originalInput = parsedInput.data.query;
  const cacheKey = `search:${normalizeCacheKey(originalInput)}`;

  try {
    const cached = await searchParseCache.get(cacheKey);
    if (cached) {
      return res.json({
        fallback_query: originalInput,
        filters: cached.filters,
        db_specialty_slug: cached.db_specialty_slug,
        vibe_label: cached.vibe_label,
        cached: true,
        source: 'cache'
      });
    }
  } catch {
    // Continue uncached
  }

  if (!isGeminiConfigured()) {
    return res.json({
      fallback_query: originalInput,
      filters: null,
      cached: false,
      source: 'fallback_unconfigured'
    });
  }

  try {
    const filters = await generateStructuredJson({
      model: MODELS.FAST_ROUTER,
      contents: `Parse this Indian patient healthcare search query into structured filters. Understand English and Hinglish (e.g., "daant mein dard" -> dentist, "skin doc" -> dermatologist, "bal jhadna" -> dermatologist, "mahila doctor" / "lady doc" -> gender female, "abhi khula" -> open_now true, "sasta" / "under 500" -> max_fee_inr 500, "ghar baithe" / "online" / "video" -> mode video, "accha samjhata" -> explains_clearly). Return null for any filter not implied. Never invent diagnoses.\n\nQuery: "${originalInput}"`,
      systemInstruction: 'You are a strict search filter parser for an Indian doctor directory. Extract only explicitly stated or clearly implied search filters matching the JSON schema.',
      responseJsonSchema: toGeminiJsonSchema(SearchFiltersSchema),
      schema: SearchFiltersSchema,
      temperature: 0,
      timeoutMs: 3000
    });

    const dbSlug = filters.specialty_slug ? toDbSpecialtySlug(filters.specialty_slug) : null;
    const vibeLabel = filters.vibe_tag ? VIBE_TAG_TO_LABEL[filters.vibe_tag] : null;
    const payload = { filters, db_specialty_slug: dbSlug, vibe_label: vibeLabel };
    await searchParseCache.set(cacheKey, payload);

    return res.json({
      fallback_query: originalInput,
      ...payload,
      cached: false,
      source: 'gemini'
    });
  } catch {
    return res.json({
      fallback_query: originalInput,
      filters: null,
      cached: false,
      source: 'fallback_error'
    });
  }
});

// 2. Smart Symptom Checker & Matcher
router.post('/triage', async (req, res) => {
  const parsedInput = TriageInputSchema.safeParse(req.body || {});
  if (!parsedInput.success) {
    return res.status(400).json({ error: 'Please describe your symptom before matching.' });
  }

  const { symptomInput, answers } = parsedInput.data;
  const combinedText = [
    symptomInput,
    ...answers.map((a) => `${a.question} ${a.answer}`)
  ].join(' ');

  // Zero-latency deterministic emergency guard BEFORE any LLM call
  const redFlags = detectEmergencyRedFlags(combinedText);
  if (redFlags.length > 0 || hasEmergencyRedFlag(combinedText)) {
    return res.json({
      status: 'emergency',
      urgency_level: 'urgent_24_7',
      red_flag_matches: redFlags,
      headline: 'Immediate Emergency Evaluation Recommended',
      plain_english_reason: 'These symptoms can signal a serious medical emergency. Please do not wait for a routine clinic token.',
      red_flag_warning: 'Call 112 (or your local ambulance) or go straight to the nearest 24/7 Emergency department right now.',
      redirect_route: '/emergency',
      disclaimer: AI_DISCLAIMER,
      source: 'emergency_guard'
    });
  }

  if (!isGeminiConfigured()) {
    return res.json(heuristicTriageFallback(combinedText));
  }

  const answerSummary = answers.length
    ? `\nFollow-up answers provided:\n${answers.map((a, i) => `${i + 1}. ${a.question}: ${a.answer}`).join('\n')}`
    : '\nFollow-up answers provided: none yet.';

  const prompt = `Patient symptom description (English or Hinglish; no personal identifiers):\n"${symptomInput}"${answerSummary}\n\nValid specialty slugs: ${TRIAGE_SPECIALTY_SLUGS.join(', ')}.\n\nRules:\n- NEVER diagnose a disease, name medicines, or recommend dosages.\n- If the input is vague/ambiguous (e.g. "not feeling well", "pain", "bukhar" without context) AND answers count is 0, set status="needs_clarification" and provide at most 2 short, tapable follow_up_questions each with 2 to 4 quick_options.\n- Otherwise set status="ready", pick the single best valid specialty slug, write a calm 1-2 sentence plain_english_reason (non-diagnostic), set urgency_level ("routine" or "same_day"; use "urgent_24_7" only for severe warning signs), and include red_flag_warning if the user should watch for worsening signs (else null).`;

  try {
    const out = await generateStructuredJson({
      model: MODELS.FAST_ROUTER,
      contents: prompt,
      systemInstruction: 'You are a calm, jargon-free healthcare routing assistant for India. Never diagnose, never prescribe, never recommend dosages. Output valid JSON strictly matching the schema.',
      responseJsonSchema: toGeminiJsonSchema(TriageLlmOutputSchema),
      schema: TriageLlmOutputSchema,
      temperature: 0.1,
      timeoutMs: 6000
    });

    if (out.status === 'needs_clarification' && answers.length === 0 && out.follow_up_questions.length > 0) {
      return res.json({
        status: 'needs_clarification',
        urgency_level: out.urgency_level === 'urgent_24_7' ? 'same_day' : out.urgency_level,
        follow_up_questions: out.follow_up_questions.slice(0, 2),
        disclaimer: AI_DISCLAIMER,
        source: 'gemini'
      });
    }

    const slug = out.recommended_specialty_slug || 'general-physician';
    const dbSlug = toDbSpecialtySlug(slug);
    return res.json({
      status: 'ready',
      urgency_level: out.urgency_level,
      recommended_specialty_slug: slug,
      db_specialty_slug: dbSlug,
      recommended_specialty_label: out.recommended_specialty_label || SPECIALTY_LABELS[slug],
      plain_english_reason: out.plain_english_reason || `A ${SPECIALTY_LABELS[slug]} is a helpful specialist to evaluate these symptoms safely.`,
      red_flag_warning: out.red_flag_warning || null,
      redirect_route: out.urgency_level === 'urgent_24_7' ? '/emergency' : `/specialties/${dbSlug}`,
      disclaimer: AI_DISCLAIMER,
      source: 'gemini'
    });
  } catch {
    return res.json(heuristicTriageFallback(combinedText));
  }
});

// 3. Multimodal Prescription & Lab Vault Scanner
router.post('/vault/scan', (req, res) => {
  const userId = getAuthenticatedUserId(req);
  if (!userId) {
    return res.status(401).json({
      error: 'Please sign in to scan documents into your Health Vault.',
      fallback: 'manual'
    });
  }

  scanUpload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) {
      if (uploadErr.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: 'File must be 10 MB or smaller. You can still enter details manually.',
          fallback: 'manual'
        });
      }
      return res.status(415).json({
        error: uploadErr.message || 'Unsupported file type. Upload JPG, PNG, WEBP, or PDF.',
        fallback: 'manual'
      });
    }

    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        error: 'Attach a prescription photo or PDF to scan.',
        fallback: 'manual'
      });
    }

    if (!isGeminiConfigured()) {
      return res.status(503).json({
        error: 'AI document scanning is not configured yet (missing GEMINI_API_KEY). You can fill in the details manually below.',
        fallback: 'manual'
      });
    }

    const base64Data = req.file.buffer.toString('base64');
    const mimeType = req.file.mimetype;

    try {
      const extracted = await generateStructuredJson({
        model: MODELS.MULTIMODAL,
        contents: [
          {
            inlineData: {
              mimeType,
              data: base64Data
            }
          },
          'Extract structured medical record fields from this uploaded prescription, lab report, or clinic bill.\nStrict rules:\n- DO NOT hallucinate illegible handwriting. If unsure, lower confidence to "medium" or "low" and set needs_manual_verification=true.\n- Translate shorthand frequencies into plain English: OD -> "Once daily", BD/BID -> "Twice daily", TDS/TID -> "Three times daily", QID -> "Four times daily", HS -> "At bedtime", PC -> "After meals", AC -> "Before meals", SOS -> "As needed".\n- For lab_highlights, provide a calm 1-sentence non-diagnostic note (never diagnose disease or prescribe treatment).\n- STRIP AND OMIT all patient personal identifiers (patient name, phone number, email, home address, ABHA/Aadhaar/ID numbers). Return doctor/lab/clinic name only.\n- Never recommend new medicines or change dosages.'
        ],
        systemInstruction: 'You are a careful medical OCR extractor for India. Preserve exact written values without guessing, omit patient PII, and never diagnose or recommend dosages.',
        responseJsonSchema: toGeminiJsonSchema(VaultScanOutputSchema),
        schema: VaultScanOutputSchema,
        temperature: 0,
        timeoutMs: 8000
      });

      const hasUncertainMed = extracted.medications.some(
        (m) => m.confidence === 'medium' || m.confidence === 'low'
      );
      const needsVerification = Boolean(extracted.needs_manual_verification || hasUncertainMed);

      return res.json({
        ok: true,
        scan: {
          ...extracted,
          needs_manual_verification: needsVerification
        },
        review_banner: needsVerification
          ? 'Please double-check highlighted fields against your original document — some handwritten text had lower confidence.'
          : null,
        disclaimer: AI_DISCLAIMER
      });
    } catch {
      return res.status(502).json({
        error: 'Could not scan this file automatically right now. Please enter the record details manually.',
        fallback: 'manual'
      });
    }
  });
});

module.exports = router;
