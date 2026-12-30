'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

const { hasEmergencyRedFlag, detectEmergencyRedFlags } = require('../lib/emergency-guard');
const { AiCache, normalizeCacheKey } = require('../lib/ai-cache');
const { estimateLiveWaitMins, summarizeVibeReviews } = require('../lib/ai-insights');
const {
  TRIAGE_SPECIALTY_SLUGS,
  toDbSpecialtySlug,
  toGeminiJsonSchema,
  SearchFiltersSchema,
  SearchParseInputSchema,
  TriageInputSchema,
  TriageLlmOutputSchema,
  VaultScanOutputSchema
} = require('../lib/ai-schemas');

test('hasEmergencyRedFlag catches English and Hinglish emergency phrases', () => {
  const emergencies = [
    'severe chest pain radiating to left arm',
    'chest tightness since 10 minutes',
    'seene mein dard ho raha hai',
    'difficulty breathing right now',
    'saans nahi aa rahi',
    'face drooping and slurred speech stroke',
    'my uncle had seizures and fits',
    'heavy bleeding that wont stop',
    'vomiting blood after cough',
    'khoon ki ulti hui',
    'patient is unconscious and collapsed',
    'woh behosh ho gaya',
    'sudden vision loss in one eye',
    'severe head injury after road accident',
    'overdose of sleeping pills',
    'zahar kha liya hai',
    'I want to kill myself'
  ];
  for (const phrase of emergencies) {
    assert.equal(hasEmergencyRedFlag(phrase), true, `Expected emergency match for: "${phrase}"`);
    assert.ok(detectEmergencyRedFlags(phrase).length > 0, `Expected non-empty matches for: "${phrase}"`);
  }
});

test('hasEmergencyRedFlag does NOT false-positive on routine symptoms', () => {
  const routine = [
    'mild acne on forehead',
    'routine dental cleaning',
    'daant mein dard since yesterday',
    'knee pain after gym workout',
    'mild cold and runny nose',
    'anxiety and poor sleep due to exams',
    'irregular periods and mild cramps',
    'dry eyes from laptop screen',
    'bal jhadna aur dandruff',
    'acidity after spicy food'
  ];
  for (const phrase of routine) {
    assert.equal(hasEmergencyRedFlag(phrase), false, `False positive on routine phrase: "${phrase}"`);
  }
});

test('SearchFiltersSchema & SearchParseInputSchema validate and reject malformed payloads', () => {
  const valid = SearchFiltersSchema.parse({
    specialty_slug: 'dermatologist',
    max_fee_inr: 500,
    gender: 'female',
    open_now: true,
    mode: 'in_clinic',
    vibe_tag: 'no_pushy_upsells',
    language: 'Hindi'
  });
  assert.equal(valid.specialty_slug, 'dermatologist');

  assert.throws(() => SearchFiltersSchema.parse({ specialty_slug: 'witch-doctor', max_fee_inr: 500, gender: null, open_now: null, mode: null, vibe_tag: null, language: null }));
  assert.throws(() => SearchFiltersSchema.parse({ specialty_slug: null, max_fee_inr: 5, gender: null, open_now: null, mode: null, vibe_tag: null, language: null }));
  assert.throws(() => SearchParseInputSchema.parse({ query: '   ' }));

  const jsonSchema = toGeminiJsonSchema(SearchFiltersSchema);
  assert.equal(jsonSchema.type, 'object');
  assert.equal('$schema' in jsonSchema, false);
  assert.equal('additionalProperties' in jsonSchema, false);
});

test('Triage schemas enforce max 3 answers, valid specialty slugs, and 2-4 quick options', () => {
  const okInput = TriageInputSchema.parse({
    symptomInput: 'headache',
    answers: [{ question: 'How long?', answer: '2 days' }]
  });
  assert.equal(okInput.answers.length, 1);

  assert.throws(() => TriageInputSchema.parse({
    symptomInput: 'headache',
    answers: [
      { question: 'Q1', answer: 'A1' },
      { question: 'Q2', answer: 'A2' },
      { question: 'Q3', answer: 'A3' },
      { question: 'Q4', answer: 'A4' }
    ]
  }));

  const okClarify = TriageLlmOutputSchema.parse({
    status: 'needs_clarification',
    urgency_level: 'routine',
    follow_up_questions: [{ question: 'Where is the pain?', quick_options: ['Head', 'Stomach', 'Joint'] }],
    recommended_specialty_slug: null,
    recommended_specialty_label: null,
    plain_english_reason: null,
    red_flag_warning: null
  });
  assert.equal(okClarify.follow_up_questions.length, 1);

  assert.throws(() => TriageLlmOutputSchema.parse({
    status: 'ready',
    urgency_level: 'routine',
    follow_up_questions: [],
    recommended_specialty_slug: 'invalid-slug',
    recommended_specialty_label: 'X',
    plain_english_reason: 'Y',
    red_flag_warning: null
  }));

  for (const s of TRIAGE_SPECIALTY_SLUGS) {
    assert.ok(toDbSpecialtySlug(s), `Missing DB mapping for ${s}`);
  }
});

test('VaultScanOutputSchema validates structured scan and rejects invalid confidence', () => {
  const ok = VaultScanOutputSchema.parse({
    document_category: 'prescription',
    document_date: '2026-12-20',
    doctor_or_lab_name: 'City Care Hospital',
    summary_title: 'Dermatology Follow-Up Prescription',
    medications: [{ name: 'Cetirizine', dosage: '10 mg', frequency: 'Once daily at bedtime', duration: '5 days', confidence: 'medium' }],
    lab_highlights: [{ marker: 'Vitamin D', value: '22 ng/mL', reference_range: '30-100 ng/mL', status: 'low', note: 'Slightly below the typical lab reference range; discuss with your doctor.' }],
    suggested_followup_days: 14,
    needs_manual_verification: true
  });
  assert.equal(ok.medications[0].confidence, 'medium');

  assert.throws(() => VaultScanOutputSchema.parse({
    document_category: 'prescription',
    document_date: null,
    doctor_or_lab_name: null,
    summary_title: 'Bad',
    medications: [{ name: 'X', dosage: null, frequency: null, duration: null, confidence: 'guessed' }],
    lab_highlights: [],
    suggested_followup_days: null,
    needs_manual_verification: false
  }));
});

test('AiCache normalizes keys, expires TTL, and evicts LRU entries', async () => {
  const cache = new AiCache({ ttlMs: 80, maxEntries: 2 });
  assert.equal(normalizeCacheKey('  Female Skin Doc!  '), 'female skin doc');
  await cache.set('Female Skin Doc!', { ok: 1 });
  assert.deepEqual(await cache.get('female   skin doc'), { ok: 1 });

  await cache.set('second query', { ok: 2 });
  await cache.get('female skin doc'); // touch first so second is oldest
  await cache.set('third query', { ok: 3 });
  assert.equal(await cache.get('second query'), null);
  assert.deepEqual(await cache.get('third query'), { ok: 3 });

  await new Promise((r) => setTimeout(r, 110));
  assert.equal(await cache.get('third query'), null);
});

test('ai-insights estimateLiveWaitMins and summarizeVibeReviews', async () => {
  const wait = estimateLiveWaitMins({
    queueLength: 3,
    historicalAvgMins: 10,
    accuracyVotes: ['longer', 'longer', 'longer', 'exact'],
    breakOffsetMins: 5
  });
  assert.ok(wait.estimatedWaitMins > 35);
  assert.equal(wait.confidence, 'medium');

  const summary = await summarizeVibeReviews([
    { rating: 5, waitAccuracy: 'exact', vibeTags: ['On-Time', 'Explains Clearly'] },
    { rating: 4, waitAccuracy: 'shorter', vibeTags: ['On-Time', 'Judgment-Free'] },
    { rating: 5, waitAccuracy: 'longer', vibeTags: ['Explains Clearly'] }
  ]);
  assert.equal(summary.reviewCount, 3);
  assert.equal(summary.avgRating, 4.7);
  assert.equal(summary.waitAccuracyPercent, 67);
  assert.ok(summary.summary.includes('On-Time'));
});

test('Express /api/ai routes handle emergency bypass, fallbacks, auth, and validation', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevJwt = process.env.JWT_SECRET;
  delete process.env.GEMINI_API_KEY;
  process.env.JWT_SECRET = 'test-secret-for-unit-tests-only-123456';

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/ai', require('../server/ai-routes'));
  const server = http.createServer(app);
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Search parse fallback without key
    const sp = await fetch(`${base}/api/ai/search-parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'female skin doc under 500' })
    });
    assert.equal(sp.status, 200);
    const spData = await sp.json();
    assert.equal(spData.fallback_query, 'female skin doc under 500');
    assert.equal(spData.filters, null);

    // 2. Triage Hinglish emergency bypass
    const em = await fetch(`${base}/api/ai/triage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symptomInput: 'seene mein dard aur saans nahi aa rahi', answers: [] })
    });
    assert.equal(em.status, 200);
    const emData = await em.json();
    assert.equal(emData.status, 'emergency');
    assert.equal(emData.urgency_level, 'urgent_24_7');
    assert.equal(emData.redirect_route, '/emergency');
    assert.equal(emData.source, 'emergency_guard');

    // 3. Triage routine fallback without key
    const rt = await fetch(`${base}/api/ai/triage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symptomInput: 'daant mein dard', answers: [] })
    });
    assert.equal(rt.status, 200);
    const rtData = await rt.json();
    assert.equal(rtData.status, 'ready');
    assert.equal(rtData.recommended_specialty_slug, 'dentist');
    assert.equal(rtData.redirect_route, '/specialties/dental');

    // 4. Vault scan requires auth (401)
    const unauth = await fetch(`${base}/api/ai/vault/scan`, { method: 'POST' });
    assert.equal(unauth.status, 401);

    // 5. Vault scan rejects disallowed MIME (415) when authenticated
    const token = jwt.sign({ userId: 'test-user' }, process.env.JWT_SECRET);
    const badFd = new FormData();
    badFd.append('file', new Blob(['hello'], { type: 'text/plain' }), 'notes.txt');
    const badMime = await fetch(`${base}/api/ai/vault/scan`, {
      method: 'POST',
      headers: { Cookie: `wimd_session=${token}` },
      body: badFd
    });
    assert.equal(badMime.status, 415);

    // 6. Vault scan returns graceful manual fallback (503) when GEMINI_API_KEY unset
    const okFd = new FormData();
    okFd.append('file', new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }), 'rx.jpg');
    const noKey = await fetch(`${base}/api/ai/vault/scan`, {
      method: 'POST',
      headers: { Cookie: `wimd_session=${token}` },
      body: okFd
    });
    assert.equal(noKey.status, 503);
    const noKeyData = await noKey.json();
    assert.equal(noKeyData.fallback, 'manual');
  } finally {
    server.close();
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    else delete process.env.GEMINI_API_KEY;
    if (prevJwt !== undefined) process.env.JWT_SECRET = prevJwt;
    else delete process.env.JWT_SECRET;
  }
});
