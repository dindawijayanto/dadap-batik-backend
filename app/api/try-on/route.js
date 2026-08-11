// app/api/try-on/route.js
import { NextResponse } from 'next/server';
import { generateBatikMockup } from '../../../lib/geminiService';
import { checkRateLimit } from '../../../lib/rateLimit';

export const maxDuration = 120;

// Restrict this to your actual deployed frontend origin(s). Do NOT use '*'
// here — an open CORS policy on this route would let any website burn your
// Gemini quota by calling it from a visitor's browser.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173').split(',');

function corsHeaders(origin) {
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

export async function OPTIONS(request) {
  const origin = request.headers.get('origin') || '';
  return new NextResponse(null, { status: 204, headers: corsHeaders(origin) });
}

export async function POST(request) {
  const origin = request.headers.get('origin') || '';
  const headers = corsHeaders(origin);

  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown';

  const rate = checkRateLimit(ip);
  if (!rate.allowed) {
    return NextResponse.json({ success: false, message: rate.reason }, { status: 429, headers });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, message: 'Body permintaan tidak valid (harus JSON).' },
      { status: 400, headers }
    );
  }

  const { fabricImageUrl, modelImageUrl, gender, clothingType } = body || {};

  const validationError = validate({ fabricImageUrl, modelImageUrl, gender, clothingType });
  if (validationError) {
    return NextResponse.json({ success: false, message: validationError }, { status: 422, headers });
  }

  try {
    const image = await generateBatikMockup(fabricImageUrl, modelImageUrl, gender, clothingType);
    return NextResponse.json({ success: true, image }, { headers });
  } catch (err) {
    // Errors thrown from geminiService.js are already safe, user-facing
    // messages that never include the API key.
    console.error('[api/try-on] generation failed:', err.message);
    return NextResponse.json({ success: false, message: err.message }, { status: 502, headers });
  }
}

function validate({ fabricImageUrl, modelImageUrl, gender, clothingType }) {
  if (!fabricImageUrl || !isValidUrl(fabricImageUrl)) return 'fabricImageUrl tidak valid.';
  if (!modelImageUrl || !isValidUrl(modelImageUrl)) return 'modelImageUrl tidak valid.';
  if (!['male', 'female'].includes(gender)) return 'gender harus male atau female.';
  if (!['short', 'long'].includes(clothingType)) return 'clothingType harus short atau long.';
  return null;
}

function isValidUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}
