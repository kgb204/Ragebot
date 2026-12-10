// Best-effort, in-memory, per-IP fixed-window rate limiter.
// Each serverless instance keeps its own counters, so a busy deployment
// with several warm instances allows somewhat more than the limit. For a
// hard limit, add a Vercel Firewall rate-limit rule on /api/chat as well.

const WINDOW_MS = 60_000;
const MAX_KEYS = 5_000;
const buckets = new Map();

export function clientIp(req) {
  const real = req.headers['x-real-ip'];
  if (typeof real === 'string' && real) return real.trim();
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

// Returns { ok: true } or { ok: false, retryAfter: seconds }.
export function checkRateLimit(key, limit, now = Date.now()) {
  let b = buckets.get(key);
  if (!b || now - b.start >= WINDOW_MS) {
    b = { start: now, count: 0 };
    buckets.set(key, b);
  }
  b.count += 1;

  if (buckets.size > MAX_KEYS) {
    for (const [k, v] of buckets) {
      if (now - v.start >= WINDOW_MS) buckets.delete(k);
    }
  }

  if (b.count > limit) {
    return { ok: false, retryAfter: Math.ceil((b.start + WINDOW_MS - now) / 1000) };
  }
  return { ok: true };
}
