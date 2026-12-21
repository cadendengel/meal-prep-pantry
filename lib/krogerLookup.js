/**
 * Kroger store search and price lookup for GET /api/product, through the
 * plain client in lib/kroger.js.
 *
 * Answers are cached in the shared krogerCache collection: Kroger's public
 * store and price data only, never a userId. Each user may make
 * KROGER_USER_MAX lookups an hour that miss the cache, so one account cannot
 * spend the daily quota every user shares.
 *
 * Each lookup resolves to {status, body} and, for 429 and 503,
 * retryAfterSeconds; the handler only sets the header and sends.
 */

import { getKrogerCacheCollection, getRateLimitsCollection } from './mongodb.js';
import { consumeWindow } from './rateLimitStore.js';
import { isKrogerConfigured, findLocations, getProductAtLocation, KrogerError } from './kroger.js';

export const LOCATIONS_TTL_MS = 24 * 60 * 60 * 1000;
export const PRICE_TTL_MS = 60 * 60 * 1000;
export const KROGER_USER_MAX = 100;
export const KROGER_USER_WINDOW_MS = 60 * 60 * 1000;
export const DEFAULT_RETRY_AFTER_SECONDS = 60;

/**
 * Stores near a ZIP code: {locations: [...]}.
 *
 * @param {string} zip - A checked 5-digit ZIP code
 * @param {string} userId - The signed-in user
 * @param {{now?: number}} [options] - Clock in milliseconds, for tests
 */
export function lookupLocations(zip, userId, { now = Date.now() } = {}) {
  return lookup({
    key: `loc:${zip}`,
    ttlMs: LOCATIONS_TTL_MS,
    userId,
    now,
    load: () => findLocations(zip),
    answer: (locations) => ({ locations }),
  });
}

/**
 * A product's price at one store: {product: {...}}, {found: false} included.
 *
 * @param {string} upc - A checked barcode of 8 to 14 digits
 * @param {string} locationId - A checked Kroger locationId
 * @param {string} userId - The signed-in user
 * @param {{now?: number}} [options] - Clock in milliseconds, for tests
 */
export function lookupPrice(upc, locationId, userId, { now = Date.now() } = {}) {
  const code = upc.trim();
  return lookup({
    key: `price:${locationId}:${code}`,
    ttlMs: PRICE_TTL_MS,
    userId,
    now,
    load: () => getProductAtLocation(code, locationId),
    answer: (product) => ({ product }),
  });
}

async function lookup({ key, ttlMs, userId, now, load, answer }) {
  if (!isKrogerConfigured()) {
    return { status: 503, body: { error: 'Kroger lookup is not configured' } };
  }

  // A cache failure is not the user's problem: go on as a miss.
  let cache = null;
  try {
    cache = await getKrogerCacheCollection();
    const doc = await cache.findOne({ _id: key });
    // The TTL monitor runs about once a minute, so an expired document can
    // still be there; one without a usable expiresAt or value is a miss too.
    if (doc && doc.expiresAt instanceof Date && doc.expiresAt.getTime() > now && 'value' in doc) {
      return { status: 200, body: answer(doc.value) };
    }
  } catch (error) {
    console.error('Kroger cache read failed:', error?.message);
  }

  // Only lookups that reach Kroger count. A limiter failure goes on without
  // the limit, as the other limits do.
  let limit = { limited: false, retryAfterSeconds: 0 };
  try {
    limit = await consumeWindow(await getRateLimitsCollection(), `kroger:${userId}`, {
      max: KROGER_USER_MAX,
      windowMs: KROGER_USER_WINDOW_MS,
      now,
    });
  } catch (error) {
    console.error('Kroger rate limit failed:', error?.message);
  }
  if (limit.limited) {
    return {
      status: 429,
      body: { error: 'Too many Kroger lookups. Please try again later.' },
      retryAfterSeconds: limit.retryAfterSeconds,
    };
  }

  let value;
  try {
    value = await load();
  } catch (error) {
    // Name, status and message only: never the whole error, a header or the
    // environment. KrogerError messages carry no credentials.
    console.error('Kroger lookup failed:', error?.name, error?.status, error?.message);
    if (error instanceof KrogerError && error.status === 429) {
      return {
        status: 503,
        body: { error: 'Kroger is busy, try again later' },
        retryAfterSeconds: error.retryAfterSeconds ?? DEFAULT_RETRY_AFTER_SECONDS,
      };
    }
    return { status: 502, body: { error: 'Kroger lookup failed' } };
  }

  if (cache) {
    try {
      await cache.updateOne(
        { _id: key },
        { $set: { value, expiresAt: new Date(now + ttlMs) } },
        { upsert: true },
      );
    } catch (error) {
      console.error('Kroger cache write failed:', error?.message);
    }
  }

  return { status: 200, body: answer(value) };
}
