'use strict';

const { z } = require('zod');

const TRIAGE_SPECIALTY_SLUGS = [
  'general-physician',
  'dermatologist',
  'dentist',
  'ent-specialist',
  'ophthalmologist',
  'gynecologist',
  'orthopedic',
  'psychiatrist-therapist',
  'pediatrician',
  'gastroenterologist',
  'cardiologist'
];

const SPECIALTY_SLUG_TO_DB = Object.freeze({
  'general-physician': 'general-medicine',
  dermatologist: 'dermatology',
  dentist: 'dental',
  'ent-specialist': 'ent',
  ophthalmologist: 'ophthalmology',
  gynecologist: 'gynecology',
  orthopedic: 'orthopedics',
  'psychiatrist-therapist': 'mental-health',
  pediatrician: 'pediatrics',
  gastroenterologist: 'general-medicine',
  cardiologist: 'cardiology'
});

const SPECIALTY_LABELS = Object.freeze({
  'general-physician': 'General Physician',
  dermatologist: 'Dermatologist',
  dentist: 'Dentist',
  'ent-specialist': 'ENT Specialist',
  ophthalmologist: 'Eye Specialist',
  gynecologist: "Women's Health (OB-GYN)",
  orthopedic: 'Orthopedic & Sports',
  'psychiatrist-therapist': 'Psychiatrist & Therapist',
  pediatrician: 'Pediatrician',
  gastroenterologist: 'Gastroenterologist',
  cardiologist: 'Cardiologist'
});

const VIBE_TAG_SLUGS = ['judgment_free', 'on_time', 'explains_clearly', 'no_pushy_upsells'];

const VIBE_TAG_TO_LABEL = Object.freeze({
  judgment_free: 'Judgment-Free',
  on_time: 'On-Time',
  explains_clearly: 'Explains Clearly',
  no_pushy_upsells: 'No Pushy Upsells'
});

function toDbSpecialtySlug(slug) {
  if (!slug) return null;
  if (SPECIALTY_SLUG_TO_DB[slug]) return SPECIALTY_SLUG_TO_DB[slug];
  const values = Object.values(SPECIALTY_SLUG_TO_DB);
  return values.includes(slug) ? slug : 'general-medicine';
}

// Removes JSON Schema metadata keywords not accepted by Gemini's responseJsonSchema subset
function stripUnsupportedSchemaKeys(node) {
  if (Array.isArray(node)) return node.map(stripUnsupportedSchemaKeys);
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const [key, val] of Object.entries(node)) {
    if (key === '$schema' || key === 'additionalProperties') continue;
    out[key] = stripUnsupportedSchemaKeys(val);
  }
  return out;
}

function toGeminiJsonSchema(zodSchema) {
  return stripUnsupportedSchemaKeys(z.toJSONSchema(zodSchema));
}

// 1. Search Query-to-Filter Schema
const SearchFiltersSchema = z.object({
  specialty_slug: z.enum(TRIAGE_SPECIALTY_SLUGS).nullable(),
  max_fee_inr: z.number().int().min(100).max(10000).nullable(),
  gender: z.enum(['female', 'male']).nullable(),
  open_now: z.boolean().nullable(),
  mode: z.enum(['in_clinic', 'video']).nullable(),
  vibe_tag: z.enum(VIBE_TAG_SLUGS).nullable(),
  language: z.string().trim().min(2).max(40).nullable()
});

const SearchParseInputSchema = z.object({
  query: z.string().trim().min(1).max(300)
});

// 2. Symptom Triage Schema
const TriageAnswerSchema = z.object({
  question: z.string().trim().min(1).max(240),
  answer: z.string().trim().min(1).max(160)
});

const TriageInputSchema = z.object({
  symptomInput: z.string().trim().min(1).max(600),
  answers: z.array(TriageAnswerSchema).max(3).default([])
});

const TriageQuestionSchema = z.object({
  question: z.string().trim().min(3).max(200),
  quick_options: z.array(z.string().trim().min(1).max(60)).min(2).max(4)
});

const TriageLlmOutputSchema = z.object({
  status: z.enum(['needs_clarification', 'ready']),
  urgency_level: z.enum(['routine', 'same_day', 'urgent_24_7']),
  follow_up_questions: z.array(TriageQuestionSchema).max(2),
  recommended_specialty_slug: z.enum(TRIAGE_SPECIALTY_SLUGS).nullable(),
  recommended_specialty_label: z.string().trim().max(80).nullable(),
  plain_english_reason: z.string().trim().max(400).nullable(),
  red_flag_warning: z.string().trim().max(300).nullable()
});

// 3. Multimodal Vault Scan Schema
const MedicationItemSchema = z.object({
  name: z.string().trim().min(1).max(160),
  dosage: z.string().trim().max(80).nullable(),
  frequency: z.string().trim().max(160).nullable(),
  duration: z.string().trim().max(80).nullable(),
  confidence: z.enum(['high', 'medium', 'low'])
});

const LabHighlightSchema = z.object({
  marker: z.string().trim().min(1).max(120),
  value: z.string().trim().min(1).max(60),
  reference_range: z.string().trim().max(80).nullable(),
  status: z.enum(['normal', 'high', 'low', 'borderline', 'unknown']),
  note: z.string().trim().max(240)
});

const VaultScanOutputSchema = z.object({
  document_category: z.enum(['prescription', 'lab_report', 'bill', 'other']),
  document_date: z.string().trim().max(40).nullable(),
  doctor_or_lab_name: z.string().trim().max(160).nullable(),
  summary_title: z.string().trim().min(1).max(180),
  medications: z.array(MedicationItemSchema).max(30),
  lab_highlights: z.array(LabHighlightSchema).max(30),
  suggested_followup_days: z.number().int().min(1).max(365).nullable(),
  needs_manual_verification: z.boolean()
});

module.exports = {
  TRIAGE_SPECIALTY_SLUGS,
  SPECIALTY_SLUG_TO_DB,
  SPECIALTY_LABELS,
  VIBE_TAG_SLUGS,
  VIBE_TAG_TO_LABEL,
  toDbSpecialtySlug,
  toGeminiJsonSchema,
  SearchFiltersSchema,
  SearchParseInputSchema,
  TriageInputSchema,
  TriageLlmOutputSchema,
  VaultScanOutputSchema
};
