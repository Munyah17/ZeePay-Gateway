/**
 * Lightweight in-memory fixed-window rate limiter.
 *
 * Suitable for a single Node instance / serverless function with
 * warm reuse. For multi-instance deployments swap the Map for a
 * shared store (Redis/Upstash) — the call sites stay identical.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

// Periodic sweep so the map can't grow unboundedly
const SWEEP_INTERVAL = 60_000;
let lastSweep = Date.now();

function sweep(now: number) {
  if (now - lastSweep < SWEEP_INTERVAL) return;
  lastSweep = now;
  for (const [key, b] of buckets) {
    if (b.resetAt <= now) buckets.delete(key);
  }
}

export interface RateLimitResult {
  ok: boolean;
  /** Seconds until the window resets — for the Retry-After header. */
  retryAfterSec: number;
  remaining: number;
}

/**
 * Consume one slot for `key` within `windowMs`. Returns ok:false when
 * the caller exceeded `limit` requests in the current window.
 */
export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  sweep(now);

  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }

  bucket.count++;
  const remaining = Math.max(0, limit - bucket.count);
  const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

  return { ok: bucket.count <= limit, retryAfterSec, remaining };
}

/** Best-effort client IP for unauthenticated/public routes. */
export function clientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return request.headers.get('x-real-ip') || 'unknown';
}

/** Body + headers for a 429 response — wrap in NextResponse.json at the call site. */
export function rateLimitExceeded(retryAfterSec: number) {
  return {
    status: 429 as const,
    headers: { 'Retry-After': String(retryAfterSec) },
    body: { error: 'Rate limit exceeded', message: `Too many requests — retry in ${retryAfterSec}s` },
  };
}
