/**
 * Best-effort rate limiting for changing the password and deleting the account.
 * Login, forgot-password and registration count in MongoDB instead, through
 * rateLimitStore.js, and use only getClientKey from this file.
 *
 * LIMITATION: the counters here live in the memory of one serverless instance.
 * Vercel runs many instances, and it recycles them, so a caller who spreads
 * attempts across instances gets more than MAX_ATTEMPTS tries. Use
 * rateLimitStore.js when a limit must hold across instances.
 */

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;
const MAX_TRACKED_KEYS = 5000;

const attempts = new Map();

function pruneExpired(now) {
  for (const [key, entry] of attempts) {
    if (entry.resetAt <= now) {
      attempts.delete(key);
    }
  }
}

/**
 * Identify the caller. Vercel sets x-forwarded-for.
 *
 * @param {object} req - Request object
 * @returns {string} Client key
 */
export function getClientKey(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0];
  }
  return req.socket?.remoteAddress || 'unknown';
}

/**
 * Record an attempt and report whether the caller is over the limit.
 *
 * @param {string} key - Client key
 * @returns {{limited: boolean, retryAfterSeconds: number}}
 */
export function consumeAttempt(key) {
  const now = Date.now();

  if (attempts.size > MAX_TRACKED_KEYS) {
    pruneExpired(now);
  }

  const entry = attempts.get(key);

  if (!entry || entry.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return { limited: false, retryAfterSeconds: 0 };
  }

  entry.count += 1;

  if (entry.count > MAX_ATTEMPTS) {
    return {
      limited: true,
      retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000),
    };
  }

  return { limited: false, retryAfterSeconds: 0 };
}

/**
 * Clear the counter after the password has been confirmed.
 *
 * @param {string} key - Client key
 */
export function resetAttempts(key) {
  attempts.delete(key);
}

/** Number of keys currently tracked. Exists for tests, to observe pruning. */
export function getTrackedKeyCount() {
  return attempts.size;
}
