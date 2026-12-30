'use strict';

// Foundation helpers for rolling wait-time estimation and background-cached vibe review summaries.
// Pure deterministic math / aggregation first so it upgrades cleanly to ML once live logs accumulate.

/**
 * Combines live queue length, doctor historical average consultation duration,
 * and patient wait-accuracy votes ("shorter" | "exact" | "longer").
 *
 * @param {object} params
 * @param {number} params.queueLength - Patients currently waiting ahead
 * @param {number} [params.historicalAvgMins=10] - Doctor's baseline minutes per patient
 * @param {Array<'shorter'|'exact'|'longer'>} [params.accuracyVotes=[]] - Recent accuracy votes
 * @param {number} [params.breakOffsetMins=0] - Extra buffer if doctor is on break
 * @returns {{ estimatedWaitMins: number, confidence: 'high'|'medium'|'low', perPatientMins: number, adjustmentFactor: number }}
 */
function estimateLiveWaitMins({
  queueLength = 0,
  historicalAvgMins = 10,
  accuracyVotes = [],
  breakOffsetMins = 0
} = {}) {
  const safeQueue = Math.max(0, Number(queueLength) || 0);
  const baseMins = Math.min(45, Math.max(3, Number(historicalAvgMins) || 10));
  const votes = Array.isArray(accuracyVotes) ? accuracyVotes.slice(-30) : [];

  // Weighted multiplier derived from recent patient accuracy feedback
  let biasScore = 0;
  for (const vote of votes) {
    if (vote === 'longer') biasScore += 1;
    else if (vote === 'shorter') biasScore -= 1;
  }
  const normalizedBias = votes.length ? biasScore / votes.length : 0;
  const adjustmentFactor = Number((1 + normalizedBias * 0.25).toFixed(2));
  const perPatientMins = Number((baseMins * adjustmentFactor).toFixed(1));

  const rawWait = safeQueue * perPatientMins + Math.max(0, Number(breakOffsetMins) || 0);
  const estimatedWaitMins = Math.max(0, Math.round(rawWait));
  const confidence = votes.length >= 10 ? 'high' : (votes.length >= 3 ? 'medium' : 'low');

  return {
    estimatedWaitMins,
    confidence,
    perPatientMins,
    adjustmentFactor
  };
}

/**
 * Batch vibe review summarizer designed for background cron/queue caching.
 * Never call an LLM synchronously on every page render.
 *
 * @param {Array<{ vibeTags?: string[], waitAccuracy?: string, rating?: number }>} reviews
 * @param {object} [opts]
 * @param {Function} [opts.llmSummarize] - Optional async callback for offline batch summarization
 */
async function summarizeVibeReviews(reviews = [], opts = {}) {
  const list = Array.isArray(reviews) ? reviews : [];
  if (!list.length) {
    return {
      reviewCount: 0,
      avgRating: null,
      topVibes: [],
      waitAccuracyPercent: null,
      summary: 'No verified reviews yet — be the first to share your experience.',
      generatedAt: new Date().toISOString(),
      source: 'stats'
    };
  }

  const tagCounts = new Map();
  let ratingSum = 0;
  let ratingCount = 0;
  let onTimeCount = 0;
  let accuracyCount = 0;

  for (const r of list) {
    if (Number.isFinite(Number(r.rating))) {
      ratingSum += Number(r.rating);
      ratingCount += 1;
    }
    if (r.waitAccuracy === 'exact' || r.waitAccuracy === 'shorter') {
      onTimeCount += 1;
      accuracyCount += 1;
    } else if (r.waitAccuracy === 'longer') {
      accuracyCount += 1;
    }
    for (const tag of (Array.isArray(r.vibeTags) ? r.vibeTags : [])) {
      const clean = String(tag || '').trim();
      if (clean) tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1);
    }
  }

  const topVibes = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([label, count]) => ({ label, count, percent: Math.round((count / list.length) * 100) }));

  const avgRating = ratingCount ? Number((ratingSum / ratingCount).toFixed(1)) : null;
  const waitAccuracyPercent = accuracyCount ? Math.round((onTimeCount / accuracyCount) * 100) : null;

  let summary = topVibes.length
    ? `Patients most frequently highlight ${topVibes.slice(0, 2).map((v) => v.label).join(' and ')}`
    : `Based on ${list.length} verified patient visit${list.length === 1 ? '' : 's'}`;
  if (waitAccuracyPercent !== null) {
    summary += ` (${waitAccuracyPercent}% report wait times accurate or shorter).`;
  } else {
    summary += '.';
  }

  let source = 'stats';
  if (typeof opts.llmSummarize === 'function') {
    try {
      const llmText = await opts.llmSummarize({ reviewCount: list.length, avgRating, topVibes, waitAccuracyPercent });
      if (typeof llmText === 'string' && llmText.trim()) {
        summary = llmText.trim().slice(0, 260);
        source = 'batch_llm';
      }
    } catch {
      // Keep deterministic stats summary
    }
  }

  return {
    reviewCount: list.length,
    avgRating,
    topVibes,
    waitAccuracyPercent,
    summary,
    generatedAt: new Date().toISOString(),
    source
  };
}

module.exports = {
  estimateLiveWaitMins,
  summarizeVibeReviews
};
