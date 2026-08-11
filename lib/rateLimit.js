// lib/rateLimit.js
//
// Minimal in-memory sliding-window limiter, keyed by IP.
//
// NOTE: this only works correctly on a single long-running Node process
// (e.g. `next start` on a VPS/container, or `next dev`). If you deploy to a
// multi-instance serverless platform (Vercel, etc.), each instance has its
// own memory and this limiter will NOT share state across them — swap this
// for Upstash Redis (@upstash/ratelimit) or similar in that case. This is
// still strictly better than no limit at all, and is enough to stop naive
// scripted abuse, which is what burned the previous exposed key.

const WINDOW_MS = 60_000; // 1 minute
const MAX_PER_WINDOW = 5;
const DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_PER_DAY = 50;

const minuteBuckets = new Map(); // ip -> number[] (timestamps)
const dayBuckets = new Map();

function prune(list, windowMs, now) {
  return list.filter((ts) => now - ts < windowMs);
}

export function checkRateLimit(ip) {
  const now = Date.now();

  const minuteHits = prune(minuteBuckets.get(ip) || [], WINDOW_MS, now);
  const dayHits = prune(dayBuckets.get(ip) || [], DAILY_WINDOW_MS, now);

  if (minuteHits.length >= MAX_PER_WINDOW) {
    return { allowed: false, reason: 'Terlalu banyak percobaan. Coba lagi dalam beberapa saat.' };
  }
  if (dayHits.length >= MAX_PER_DAY) {
    return { allowed: false, reason: 'Batas harian tercapai. Coba lagi besok.' };
  }

  minuteHits.push(now);
  dayHits.push(now);
  minuteBuckets.set(ip, minuteHits);
  dayBuckets.set(ip, dayHits);

  return { allowed: true };
}
