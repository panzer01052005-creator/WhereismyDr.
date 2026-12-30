'use strict';

const { GoogleGenAI } = require('@google/genai');

const MODELS = Object.freeze({
  FAST_ROUTER: 'gemini-3.5-flash-lite',
  MULTIMODAL: 'gemini-helium'
});

let cachedClient = null;
let cachedKey = null;

function isGeminiConfigured() {
  return Boolean(String(process.env.GEMINI_API_KEY || '').trim());
}

function getGeminiClient() {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured.');
    err.code = 'GEMINI_NOT_CONFIGURED';
    throw err;
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({ apiKey });
    cachedKey = apiKey;
  }
  return cachedClient;
}

async function generateStructuredJson({
  model,
  contents,
  systemInstruction,
  responseJsonSchema,
  schema,
  temperature = 0.1,
  timeoutMs = 5000
}) {
  const ai = getGeminiClient();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Gemini timeout after ${timeoutMs}ms`)), timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();

  try {
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        ...(systemInstruction ? { systemInstruction } : {}),
        temperature,
        responseMimeType: 'application/json',
        responseJsonSchema,
        abortSignal: controller.signal
      }
    });

    const rawText = typeof response?.text === 'string' ? response.text.trim() : '';
    if (!rawText) {
      const err = new Error('Empty response from Gemini.');
      err.code = 'GEMINI_EMPTY_RESPONSE';
      throw err;
    }

    const parsedJson = JSON.parse(rawText);
    return schema.parse(parsedJson);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  MODELS,
  isGeminiConfigured,
  getGeminiClient,
  generateStructuredJson
};
