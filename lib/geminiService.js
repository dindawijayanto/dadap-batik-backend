// lib/geminiService.js
//
// Server-only module. This file must NEVER be imported from a "use client"
// component or from anything that ends up in the browser bundle — it reads
// process.env.GEMINI_API_KEY, which is intentionally NOT prefixed with
// NEXT_PUBLIC_, so Next.js will refuse to inline it into client code anyway.
// This file is only ever imported by app/api/try-on/route.js (a server-side
// Route Handler), so that's already guaranteed.

const MODEL = 'gemini-3.1-flash-lite-image';
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const MAX_REMOTE_IMAGE_BYTES = 8 * 1024 * 1024; // 8MB hard ceiling
const REQUEST_TIMEOUT_MS = 120_000; // Gemini image gen can be slow under load; give it more headroom than the old 45s

function getApiKey() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    throw new Error('Gemini API key is not configured on the server.');
  }
  return key;
}

function buildPrompt(gender, clothingType) {
  const sleeve = clothingType === 'long' ? 'long-sleeve' : 'short-sleeve';
  const genderLabel = gender === 'male' ? 'male' : 'female';

  return `Apply the batik fabric pattern from image 1 onto the shirt of the ${genderLabel} model in image 2. The shirt is a ${sleeve} Indonesian batik kemeja (classic collar, button-up). Preserve all original batik colors and motif details exactly. Use realistic fabric draping, natural folds, and premium texture. Keep the model's face, skin tone, and body proportions unchanged. Clean editorial background, high-end fashion photography.`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Download a remote image and return { data: base64String, mimeType }.
 * Re-validates size/type server-side — never trusts the client-supplied URL
 * blindly, even though it just fetched it from the client's own request.
 */
async function downloadAsInlinePart(url, label) {
  let response;
  try {
    response = await fetchWithTimeout(url, { headers: { Accept: 'image/*' } });
  } catch (err) {
    throw new Error(`Gagal mengambil gambar ${label} dari server.`);
  }

  if (!response.ok) {
    throw new Error(`Gagal mengambil gambar ${label} (HTTP ${response.status}).`);
  }

  const contentType = response.headers.get('content-type') || '';
  const buffer = Buffer.from(await response.arrayBuffer());

  if (buffer.length === 0) {
    throw new Error(`Gambar ${label} kosong.`);
  }

  if (buffer.length > MAX_REMOTE_IMAGE_BYTES) {
    throw new Error(`Gambar ${label} terlalu besar (maks 8MB).`);
  }

  const mimeType = contentType.startsWith('image/') ? contentType : sniffImageMime(buffer);

  if (!mimeType) {
    throw new Error(`File ${label} bukan gambar yang valid (tipe: ${contentType || 'unknown'}).`);
  }

  return { data: buffer.toString('base64'), mimeType };
}

// Minimal magic-byte sniffing fallback for servers that don't send a proper
// Content-Type (some object storage / CDNs omit it for query-stringed URLs).
function sniffImageMime(buffer) {
  const hex = buffer.subarray(0, 4).toString('hex');
  if (hex.startsWith('89504e47')) return 'image/png';
  if (hex.startsWith('ffd8ff')) return 'image/jpeg';
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF') return 'image/webp';
  if (buffer.subarray(0, 6).toString('ascii') === 'GIF87a' || buffer.subarray(0, 6).toString('ascii') === 'GIF89a') return 'image/gif';
  return null;
}

/**
 * Generate a batik try-on mockup image.
 * Mirrors the original client-side generateBatikMockup() 1:1, just running
 * server-side with the key never leaving this process.
 *
 * @returns {Promise<string>} "data:<mime>;base64,<data>"
 */
export async function generateBatikMockup(fabricImageUrl, modelImageUrl, gender, clothingType) {
  const apiKey = getApiKey();

  const [fabricPart, modelPart] = await Promise.all([
    downloadAsInlinePart(fabricImageUrl, 'fabric'),
    downloadAsInlinePart(modelImageUrl, 'model'),
  ]);

  const payload = {
    contents: [
      {
        parts: [
          { text: buildPrompt(gender, clothingType) },
          { inline_data: { mime_type: fabricPart.mimeType, data: fabricPart.data } },
          { inline_data: { mime_type: modelPart.mimeType, data: modelPart.data } },
        ],
      },
    ],
  };

  const MAX_ATTEMPTS = 3;
  const RETRYABLE_STATUSES = new Set([429, 503, 500]);
  let response;
  let lastErrorBody = '';

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      response = await fetchWithTimeout(GEMINI_ENDPOINT, {
        method: 'POST',
        headers: {
          'x-goog-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      console.error(`[GeminiService] Network error calling Gemini (attempt ${attempt}/${MAX_ATTEMPTS}):`, err.message);
      if (attempt === MAX_ATTEMPTS) {
        throw new Error('Tidak dapat menghubungi layanan Gemini. Coba lagi.');
      }
      await sleep(1000 * attempt);
      continue;
    }

    if (response.ok) break;

    lastErrorBody = await response.text().catch(() => '');
    console.error(`[GeminiService] Gemini API error (attempt ${attempt}/${MAX_ATTEMPTS})`, response.status, lastErrorBody);

    const shouldRetry = RETRYABLE_STATUSES.has(response.status) && attempt < MAX_ATTEMPTS;
    if (!shouldRetry) {
      throw new Error(
        response.status === 503
          ? 'Server Gemini sedang sibuk. Silakan coba lagi dalam beberapa menit.'
          : `Gemini did not return a successful response (HTTP ${response.status}).`
      );
    }

    // Exponential-ish backoff: 2s, then 4s before the next attempt.
    await sleep(2000 * attempt);
  }

  const json = await response.json();
  const parts = json?.candidates?.[0]?.content?.parts ?? [];

  const imagePart = parts.find((p) => p.inlineData || p.inline_data);
  if (imagePart) {
    const inline = imagePart.inlineData || imagePart.inline_data;
    const mime = inline.mimeType || inline.mime_type || 'image/png';
    return `data:${mime};base64,${inline.data}`;
  }

  const textPart = parts.find((p) => p.text)?.text ?? '(no text)';
  console.warn('[GeminiService] No image in response:', textPart);
  throw new Error('Gemini tidak mengembalikan gambar. Coba lagi atau ubah motif.');
}