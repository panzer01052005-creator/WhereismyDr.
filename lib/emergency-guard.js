'use strict';

// Deterministic, zero-latency English + Hinglish emergency red-flag detector.
// Always executed BEFORE any symptom triage LLM call.
const EMERGENCY_PATTERNS = [
  // Cardiac / chest
  { id: 'chest_pain', re: /\b(chest\s*(pain|tightness|pressure|heaviness|discomfort|squeezing)|heart\s*attack|seene\s*mein\s*(dard|bharipan|jalan|dabav)|chhati\s*mein\s*(dard|bharipan|dabav)|dil\s*(ka\s*daura|baith\s*raha))\b/i },
  // Breathing / airway
  { id: 'breathing', re: /\b(difficulty\s*breath\w*|trouble\s*breath\w*|short(ness)?\s*of\s*breath|can'?t\s*breathe|cannot\s*breathe|gasping|choking|suffocat\w*|saans\s*(nahi|lene\s*mein\s*(dikkat|takleef|pareshani)|phool\s*raha|ruk\s*rah\w*|band)|dum\s*ghut\w*)\b/i },
  // Stroke / neurological emergencies
  { id: 'stroke', re: /\b(stroke|face\s*droop\w*|slurred\s*speech|arm\s*weakness|one[\s-]*side\w*\s*(weakness|numb\w*|paralys\w*)|paralys\w*|lakwa|bolne\s*mein\s*(dikkat|takleef)|muh\s*tedha|chehra\s*tedha|sudden\s*confusion)\b/i },
  // Seizures / fits
  { id: 'seizure', re: /\b(seizure\w*|convulsion\w*|epilep\w*\s*attack|\bfits\b|daura\s*pad\w*|mirgi\s*ka\s*daura|jhatke\s*aa\s*rah\w*)\b/i },
  // Severe bleeding / blood vomiting or coughing
  { id: 'bleeding', re: /\b(heavy\s*bleed\w*|severe\s*bleed\w*|uncontrolled\s*bleed\w*|won'?t\s*stop\s*bleed\w*|profuse\s*bleed\w*|bahut\s*zyada\s*khoon|khoon\s*(nahi\s*ruk|beh\s*raha)|vomit\w*\s*blood|blood\s*in\s*vomit|cough\w*\s*up?\s*blood|khoon\s*ki\s*ulti|khansi\s*mein\s*khoon|hematemesis|hemoptysis)\b/i },
  // Unconsciousness / unresponsiveness
  { id: 'unconscious', re: /\b(unconscious\w*|unresponsive\w*|passed\s*out|fainted\s*and\s*(not|won'?t)\s*wak\w*|collapsed|behosh\w*|hosh\s*nahi|uth\s*nahi\s*rah\w*|not\s*waking\s*up)\b/i },
  // Sudden vision loss
  { id: 'vision_loss', re: /\b(sudden\s*(vision\s*loss|loss\s*of\s*vision|blindness)|went\s*blind|achanak\s*(dikhna\s*band|ankhon\s*ke\s*aage\s*andhera|andhera)|ek\s*aankh\s*se\s*dikhna\s*band)\b/i },
  // Severe head injury / trauma
  { id: 'head_injury', re: /\b(severe\s*head\s*injur\w*|head\s*trauma|skull\s*fractur\w*|major\s*(accident|crash)|sar\s*mein\s*(gambhir\s*chot|chot\s*aur\s*khoon)|sir\s*phat\w*|road\s*accident|bahut\s*bura\s*accident)\b/i },
  // Overdose / poisoning / self-harm
  { id: 'overdose_self_harm', re: /\b(overdos\w*|poison\w*|swallow\w*\s*(pills?|bleach|chemical|acid)|self[\s-]*harm|suicid\w*|want\s*to\s*die|kill\s*myself|zahar\s*kha\w*|zeher\s*kha\w*|jyada\s*(goli|dawai)\s*kha\w*|apni\s*jaan|marna\s*chaht\w*|khatam\s*karna\s*chaht\w*)\b/i },
  // Anaphylaxis / severe allergic swelling
  { id: 'anaphylaxis', re: /\b(anaphylaxis|throat\s*(closing|swelling\s*shut)|tongue\s*swelling|gala\s*band\s*ho\s*raha|lips?\s*turning\s*blue|blue\s*lips)\b/i }
];

function detectEmergencyRedFlags(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const normalized = raw.replace(/\s+/g, ' ');
  const matches = [];
  for (const entry of EMERGENCY_PATTERNS) {
    if (entry.re.test(normalized)) {
      matches.push(entry.id);
    }
  }
  return matches;
}

function hasEmergencyRedFlag(text) {
  return detectEmergencyRedFlags(text).length > 0;
}

module.exports = {
  hasEmergencyRedFlag,
  detectEmergencyRedFlags
};
