/**
 * Server-side client for Kroger's public API (Locations and Products).
 *
 * Uses the OAuth2 client-credentials grant with scope product.compact, so no
 * user signs in. The app token is kept in module memory only and reused until
 * 60 seconds before it expires. Nothing here logs: the client key, the token
 * and the Authorization header never leave a request.
 *
 * Environment: KROGER_CLIENT_ID, KROGER_CLIENT_SECRET, and optionally
 * KROGER_API_BASE (default https://api.kroger.com). All are read at call time.
 */

export const REQUEST_TIMEOUT_MS = 8000;
const DEFAULT_BASE = 'https://api.kroger.com';
const TOKEN_SKEW_MS = 60 * 1000;
const PRODUCT_ID_LENGTH = 13;

/** An error from Kroger's API. The message never contains credentials. */
export class KrogerError extends Error {
  /**
   * @param {string} message - What went wrong
   * @param {{status?: number, retryAfterSeconds?: number}} [details] - HTTP status and, for 429, the Retry-After seconds
   */
  constructor(message, { status, retryAfterSeconds } = {}) {
    super(message);
    this.name = 'KrogerError';
    this.status = status;
    if (retryAfterSeconds !== undefined) this.retryAfterSeconds = retryAfterSeconds;
  }
}

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function apiBase() {
  return (clean(process.env.KROGER_API_BASE) || DEFAULT_BASE).replace(/\/+$/, '');
}

/** True only when both the client id and the client key have text. */
export function isKrogerConfigured() {
  return Boolean(clean(process.env.KROGER_CLIENT_ID) && clean(process.env.KROGER_CLIENT_SECRET));
}

function nowMs(now) {
  if (typeof now === 'function') return Number(now());
  if (now instanceof Date) return now.getTime();
  if (typeof now === 'number') return now;
  return Date.now();
}

// {token, expiresAt (ms)} or null. A pending request is shared, so two calls
// that start together make one token request.
let cachedToken = null;
let pendingToken = null;

/** Forget the cached app token. For tests, and after a 401. */
export function resetKrogerTokenCache() {
  cachedToken = null;
  pendingToken = null;
}

async function send(url, init, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function parseRetryAfter(response) {
  const raw = response.headers?.get?.('Retry-After');
  const seconds = Number(raw);
  return raw !== null && raw !== undefined && raw !== '' && Number.isFinite(seconds) && seconds >= 0
    ? seconds
    : undefined;
}

function errorFor(response, what) {
  const status = response.status;
  if (status === 429) {
    return new KrogerError(`Kroger ${what} was rate limited (429)`, {
      status,
      retryAfterSeconds: parseRetryAfter(response),
    });
  }
  return new KrogerError(`Kroger ${what} returned ${status}`, { status });
}

/**
 * Get the app token, from memory while it is still good.
 *
 * @param {{fetchImpl?: Function, now?: Function | Date | number}} [options] - fetch to use; clock (ms) for tests
 * @returns {Promise<string>} The bearer token
 */
export async function getAppToken({ fetchImpl = globalThis.fetch, now } = {}) {
  if (cachedToken && nowMs(now) < cachedToken.expiresAt) return cachedToken.token;
  if (pendingToken) return pendingToken;

  if (!isKrogerConfigured()) {
    throw new KrogerError('Kroger is not configured', {});
  }

  const request = (async () => {
    const id = clean(process.env.KROGER_CLIENT_ID);
    const key = clean(process.env.KROGER_CLIENT_SECRET);
    const response = await send(
      `${apiBase()}/v1/connect/oauth2/token`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${id}:${key}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'product.compact' }).toString(),
      },
      fetchImpl,
    );
    if (!response.ok) throw errorFor(response, 'token request');

    const body = await response.json().catch(() => null);
    const token = body?.access_token;
    const expiresIn = Number(body?.expires_in);
    if (typeof token !== 'string' || !token) {
      throw new KrogerError('Kroger token answer had no access_token', { status: response.status });
    }
    // Without a usable expires_in, do not reuse the token.
    const lifetimeMs = Number.isFinite(expiresIn) ? expiresIn * 1000 : 0;
    cachedToken = { token, expiresAt: nowMs(now) + lifetimeMs - TOKEN_SKEW_MS };
    return token;
  })();

  pendingToken = request;
  try {
    return await request;
  } finally {
    if (pendingToken === request) pendingToken = null;
  }
}

/**
 * GET a path with the bearer token. A 401 clears the token and retries once.
 * Returns the Response (any status the caller may want to read, such as 404);
 * throws KrogerError for other non-2xx statuses.
 */
async function authedGet(path, { fetchImpl = globalThis.fetch, now } = {}, { allow404 = false } = {}) {
  const url = `${apiBase()}${path}`;
  for (let attempt = 0; ; attempt += 1) {
    const token = await getAppToken({ fetchImpl, now });
    const response = await send(
      url,
      { method: 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } },
      fetchImpl,
    );
    if (response.status === 401 && attempt === 0) {
      resetKrogerTokenCache();
      continue;
    }
    if (response.ok || (allow404 && response.status === 404)) return response;
    throw errorFor(response, 'request');
  }
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Stores near a ZIP code.
 *
 * @param {string} zip - A ZIP code
 * @param {{fetchImpl?: Function, now?: Function | Date | number}} [options] - fetch to use; clock for tests
 * @returns {Promise<Array<{locationId: string, chain: string, name: string, address: string, city: string, state: string, zipCode: string}>>} Up to 10 stores; missing fields are ''
 */
export async function findLocations(zip, options = {}) {
  const query = new URLSearchParams({ 'filter.zipCode.near': String(zip ?? '').trim(), 'filter.limit': '10' });
  const response = await authedGet(`/v1/locations?${query.toString()}`, options);
  const body = await response.json().catch(() => null);
  const list = Array.isArray(body?.data) ? body.data : [];
  return list
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry) => ({
      locationId: text(entry.locationId),
      chain: text(entry.chain),
      name: text(entry.name),
      address: text(entry.address?.addressLine1),
      city: text(entry.address?.city),
      state: text(entry.address?.state),
      zipCode: text(entry.address?.zipCode),
    }));
}

/**
 * The productIds to try for a UPC, in order: Kroger's productId is reported to
 * be the UPC without its check digit, left-padded to 13 digits, so that comes
 * first; then the full code left-padded to 13. (Not confirmed against
 * developer.kroger.com, whose pages need a browser to read.)
 */
export function productIdCandidates(upc) {
  const digits = String(upc ?? '').replace(/\s+/g, '');
  if (!/^\d+$/.test(digits)) return [];
  // A GTIN-14 with leading zeros fits in 13; anything longer cannot.
  let code = digits;
  while (code.length > PRODUCT_ID_LENGTH && code.startsWith('0')) code = code.slice(1);
  if (code.length > PRODUCT_ID_LENGTH) return [];
  const withoutCheck = code.slice(0, -1);
  const candidates = [];
  if (withoutCheck.length > 0 && withoutCheck.length <= PRODUCT_ID_LENGTH) {
    candidates.push(withoutCheck.padStart(PRODUCT_ID_LENGTH, '0'));
  }
  if (code.length <= PRODUCT_ID_LENGTH) candidates.push(code.padStart(PRODUCT_ID_LENGTH, '0'));
  return [...new Set(candidates)];
}

function priceOrNull(value) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

function mapProduct(product, productId) {
  const item = Array.isArray(product?.items) ? product.items.find((it) => it && typeof it === 'object') : null;
  if (!item) return null;
  const stock = item.inventory?.stockLevel;
  return {
    found: true,
    productId: text(product.productId) || productId,
    description: text(product.description),
    brand: text(product.brand),
    size: text(item.size),
    regularPrice: priceOrNull(item.price?.regular),
    promoPrice: priceOrNull(item.price?.promo),
    // true/false from the stock level, null when Kroger gives none
    inStock: typeof stock === 'string' && stock ? stock !== 'TEMPORARILY_OUT_OF_STOCK' : null,
  };
}

/**
 * A product's description and price at one store.
 *
 * @param {string} upc - The UPC or GTIN, digits only
 * @param {string} locationId - A Kroger locationId from findLocations
 * @param {{fetchImpl?: Function, now?: Function | Date | number}} [options] - fetch to use; clock for tests
 * @returns {Promise<{found: false} | {found: true, productId: string, description: string, brand: string, size: string, regularPrice: number | null, promoPrice: number | null, inStock: boolean | null}>} The product, or found false
 */
export async function getProductAtLocation(upc, locationId, options = {}) {
  const location = String(locationId ?? '').trim();
  if (!location) return { found: false };
  for (const productId of productIdCandidates(upc)) {
    const query = new URLSearchParams({ 'filter.locationId': location });
    const response = await authedGet(`/v1/products/${productId}?${query.toString()}`, options, { allow404: true });
    if (response.status === 404) continue;
    const body = await response.json().catch(() => null);
    const data = Array.isArray(body?.data) ? body.data[0] : body?.data;
    // A product with no item at this store cannot be priced there.
    return mapProduct(data, productId) ?? { found: false };
  }
  return { found: false };
}
