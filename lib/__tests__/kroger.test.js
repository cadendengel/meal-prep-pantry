import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { fakeReq, fakeRes, fakeProducts, fakeRateLimits } from './handlerFakes.js';

// GET /api/product?zip= and ?upc=&locationId= with fake collections and a
// stubbed lib/kroger.js, so nothing reaches Kroger or a database.
const db = vi.hoisted(() => ({ users: [], products: null, krogerCache: null, rateLimits: null, rateLimitsFail: false }));

vi.mock('../mongodb.js', () => ({
  getUsersCollection: async () => ({
    async findOne(filter) {
      return db.users.find((user) => user._id.toString() === filter._id.toString()) ?? null;
    },
  }),
  getProductsCollection: async () => db.products,
  getKrogerCacheCollection: async () => db.krogerCache,
  getRateLimitsCollection: async () => {
    if (db.rateLimitsFail) throw new Error('database unavailable');
    return db.rateLimits;
  },
}));

// The real KrogerError class stays, so the handler's instanceof check is tested.
vi.mock('../kroger.js', async (importOriginal) => ({
  ...(await importOriginal()),
  isKrogerConfigured: vi.fn(() => true),
  findLocations: vi.fn(),
  getProductAtLocation: vi.fn(),
}));

// lib/auth.js throws at import without JWT_SECRET.
process.env.JWT_SECRET = 'test-secret';
const { default: handler } = await import('../../api/product.js');
const kroger = await import('../kroger.js');
const { KrogerError } = kroger;

const NOW = new Date('2026-12-21T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const UPC = '0001111060903';
const LOCATION = '01400943';
const SECRET = 'kroger-client-key-do-not-leak';
const APP_TOKEN = 'eyJkroger-app-token-do-not-leak';

const STORES = [{ locationId: LOCATION, chain: 'KROGER', name: 'Kroger On the Rhine', address: '1 Vine St', city: 'Cincinnati', state: 'OH', zipCode: '45202' }];
const MILK = { found: true, productId: '0001111060903', description: 'Kroger 2% Milk', brand: 'Kroger', size: '1 gal', regularPrice: 3.49, promoPrice: null, inStock: true };

let me;
let token;

function tokenFor(userId) {
  return jwt.sign({ userId: userId.toString() }, 'test-secret', { expiresIn: '1h' });
}

async function get(query, { withToken = true, method = 'GET', as = token } = {}) {
  const res = fakeRes();
  await handler(fakeReq({ method, token: withToken ? as : undefined, query }), res);
  return res;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  me = new ObjectId();
  db.users = [{ _id: me, name: 'Cook' }];
  db.products = fakeProducts();
  db.krogerCache = fakeProducts();
  db.rateLimits = fakeRateLimits();
  db.rateLimitsFail = false;
  token = tokenFor(me);
  kroger.isKrogerConfigured.mockReset().mockReturnValue(true);
  kroger.findLocations.mockReset().mockResolvedValue(STORES);
  kroger.getProductAtLocation.mockReset().mockResolvedValue(MILK);
  vi.stubEnv('KROGER_CLIENT_ID', 'kroger-client-id');
  vi.stubEnv('KROGER_CLIENT_SECRET', SECRET);
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no outside calls in these tests'); }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Kroger lookups: methods and auth', () => {
  it('answers 401 without a token', async () => {
    const res = await get({ zip: '45202' }, { withToken: false });
    expect(res.code).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
    expect(kroger.findLocations).not.toHaveBeenCalled();
  });

  it('answers POST with a token with 405 and Allow GET', async () => {
    const res = await get({ zip: '45202' }, { method: 'POST' });
    expect(res.code).toBe(405);
    expect(res.headers.Allow).toBe('GET');
    expect(kroger.findLocations).not.toHaveBeenCalled();
  });

  it('answers OPTIONS with 204 and Allow GET', async () => {
    const res = await get({ zip: '45202' }, { method: 'OPTIONS', withToken: false });
    expect(res.code).toBe(204);
    expect(res.headers.Allow).toBe('GET');
  });
});

describe('Kroger lookups: input checks', () => {
  it.each(['4520', '452021', 'abcde', ''])('answers 400 for zip %j', async (zip) => {
    const res = await get({ zip });
    expect(res.code).toBe(400);
    expect(res.body).toEqual({ error: 'Enter a 5-digit ZIP code' });
    expect(kroger.findLocations).not.toHaveBeenCalled();
    expect(db.krogerCache.calls).toEqual([]);
  });

  it('answers 400 for a upc that is not 8 to 14 digits', async () => {
    const res = await get({ upc: '12ab', locationId: LOCATION });
    expect(res.code).toBe(400);
    expect(res.body).toEqual({ error: 'Enter a barcode of 8 to 14 digits.' });
    expect(kroger.getProductAtLocation).not.toHaveBeenCalled();
  });

  it.each([['bad-id!'], [undefined], ['A'.repeat(21)]])('answers 400 for locationId %j', async (locationId) => {
    const res = await get({ upc: UPC, locationId });
    expect(res.code).toBe(400);
    expect(res.body).toEqual({ error: 'Enter a Kroger store id of 1 to 20 letters or digits.' });
    expect(kroger.getProductAtLocation).not.toHaveBeenCalled();
  });

  it('answers 400 for a locationId without a upc', async () => {
    const res = await get({ locationId: LOCATION });
    expect(res.code).toBe(400);
    expect(res.body).toEqual({ error: 'Enter a barcode of 8 to 14 digits.' });
  });

  it('reads the first value of an array query', async () => {
    const res = await get({ zip: ['45202', 'junk'] });
    expect(res.code).toBe(200);
    expect(kroger.findLocations).toHaveBeenCalledWith('45202');
  });
});

describe('Kroger lookups: not configured', () => {
  it('answers 503 before any cache, limit or Kroger call', async () => {
    kroger.isKrogerConfigured.mockReturnValue(false);
    db.krogerCache = fakeProducts({ _id: 'loc:45202', value: STORES, expiresAt: new Date(NOW.getTime() + HOUR) });

    const res = await get({ zip: '45202' });

    expect(res.code).toBe(503);
    expect(res.body).toEqual({ error: 'Kroger lookup is not configured' });
    expect(db.krogerCache.calls).toEqual([]);
    expect(db.rateLimits.docs.size).toBe(0);
    expect(kroger.findLocations).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('answers 503 for a price lookup too', async () => {
    kroger.isKrogerConfigured.mockReturnValue(false);
    const res = await get({ upc: UPC, locationId: LOCATION });
    expect(res.code).toBe(503);
    expect(res.body).toEqual({ error: 'Kroger lookup is not configured' });
    expect(kroger.getProductAtLocation).not.toHaveBeenCalled();
  });
});

describe('Kroger lookups: cache', () => {
  it('a price miss calls Kroger once, and a hit within the hour serves the same answer', async () => {
    const first = await get({ upc: UPC, locationId: LOCATION });
    expect(first.code).toBe(200);
    expect(first.body).toEqual({ product: MILK });
    expect(kroger.getProductAtLocation).toHaveBeenCalledWith(UPC, LOCATION);

    const doc = db.krogerCache.docs.get(`price:${LOCATION}:${UPC}`);
    expect(doc).toEqual({ _id: `price:${LOCATION}:${UPC}`, value: MILK, expiresAt: new Date(NOW.getTime() + HOUR) });

    vi.setSystemTime(NOW.getTime() + 59 * 60 * 1000);
    const second = await get({ upc: UPC, locationId: LOCATION });
    expect(second.code).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(kroger.getProductAtLocation).toHaveBeenCalledTimes(1);
  });

  it('a zip miss is kept 24 hours and the next request is a hit', async () => {
    const first = await get({ zip: '45202' });
    expect(first.body).toEqual({ locations: STORES });
    expect(db.krogerCache.docs.get('loc:45202')).toEqual({
      _id: 'loc:45202', value: STORES, expiresAt: new Date(NOW.getTime() + 24 * HOUR),
    });

    const second = await get({ zip: '45202' });
    expect(second.body).toEqual(first.body);
    expect(kroger.findLocations).toHaveBeenCalledTimes(1);
  });

  it('stores no userId in the shared cache', async () => {
    await get({ zip: '45202' });
    await get({ upc: UPC, locationId: LOCATION });
    for (const doc of db.krogerCache.docs.values()) {
      expect(Object.keys(doc).sort()).toEqual(['_id', 'expiresAt', 'value']);
      expect(JSON.stringify(doc)).not.toContain(me.toString());
    }
  });

  it('passes {found: false} through and caches it', async () => {
    kroger.getProductAtLocation.mockResolvedValue({ found: false });
    const first = await get({ upc: UPC, locationId: LOCATION });
    const second = await get({ upc: UPC, locationId: LOCATION });
    expect(first.body).toEqual({ product: { found: false } });
    expect(second.body).toEqual({ product: { found: false } });
    expect(kroger.getProductAtLocation).toHaveBeenCalledTimes(1);
  });

  it('asks Kroger again for an expired document the TTL monitor has not removed yet', async () => {
    db.krogerCache = fakeProducts({ _id: 'loc:45202', value: [], expiresAt: new Date(NOW.getTime() - 1000) });
    const res = await get({ zip: '45202' });
    expect(res.body).toEqual({ locations: STORES });
    expect(kroger.findLocations).toHaveBeenCalledTimes(1);
    expect(db.krogerCache.docs.get('loc:45202').expiresAt).toEqual(new Date(NOW.getTime() + 24 * HOUR));
  });

  it.each([
    ['no expiresAt', { _id: 'loc:45202', value: [] }],
    ['a string expiresAt', { _id: 'loc:45202', value: [], expiresAt: '2099-01-01T00:00:00Z' }],
    ['no value', { _id: 'loc:45202', expiresAt: new Date('2099-01-01T00:00:00Z') }],
  ])('treats a document with %s as a miss', async (_label, doc) => {
    db.krogerCache = fakeProducts(doc);
    const res = await get({ zip: '45202' });
    expect(res.body).toEqual({ locations: STORES });
    expect(kroger.findLocations).toHaveBeenCalledTimes(1);
  });

  it('goes on without the cache when it cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.krogerCache.failNext = true;
    const res = await get({ zip: '45202' });
    expect(res.code).toBe(200);
    expect(res.body).toEqual({ locations: STORES });
  });

  it('does not cache a Kroger failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    kroger.findLocations.mockRejectedValueOnce(new KrogerError('Kroger request returned 500', { status: 500 }));
    await get({ zip: '45202' });
    expect(db.krogerCache.docs.size).toBe(0);
    const res = await get({ zip: '45202' });
    expect(res.code).toBe(200);
    expect(kroger.findLocations).toHaveBeenCalledTimes(2);
  });
});

describe('Kroger lookups: per-user limit', () => {
  it('answers the 101st miss in an hour with 429 and Retry-After, while another user still gets 200', async () => {
    for (let i = 0; i < 100; i += 1) {
      const upc = String(10000000 + i);
      const res = await get({ upc, locationId: LOCATION });
      expect(res.code).toBe(200);
    }

    vi.setSystemTime(NOW.getTime() + 10 * 60 * 1000);
    const limited = await get({ upc: '20000000', locationId: LOCATION });
    expect(limited.code).toBe(429);
    expect(limited.body).toEqual({ error: 'Too many Kroger lookups. Please try again later.' });
    expect(limited.headers['Retry-After']).toBe(String(50 * 60));
    expect(kroger.getProductAtLocation).toHaveBeenCalledTimes(100);

    // Cache hits are not counted, so a looked-up price is still served.
    const hit = await get({ upc: '10000000', locationId: LOCATION });
    expect(hit.code).toBe(200);

    const other = new ObjectId();
    db.users.push({ _id: other, name: 'Other' });
    const theirs = await get({ upc: '20000000', locationId: LOCATION }, { as: tokenFor(other) });
    expect(theirs.code).toBe(200);
    expect(db.rateLimits.docs.get(`kroger:${me}`).count).toBe(101);
    expect(db.rateLimits.docs.get(`kroger:${other}`).count).toBe(1);
  });

  it('goes on without the limit when the counters cannot be reached', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.rateLimitsFail = true;
    const res = await get({ zip: '45202' });
    expect(res.code).toBe(200);
    expect(res.body).toEqual({ locations: STORES });
  });
});

describe('Kroger lookups: Kroger busy or failing', () => {
  function expectNoSecrets(res, log) {
    const text = JSON.stringify(res.body) + JSON.stringify(res.headers) + JSON.stringify(log.mock.calls);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain(APP_TOKEN);
  }

  it('answers 503 with Kroger\'s Retry-After on its 429', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new KrogerError('Kroger request was rate limited (429)', { status: 429, retryAfterSeconds: 120 });
    error.token = APP_TOKEN;
    kroger.getProductAtLocation.mockRejectedValue(error);

    const res = await get({ upc: UPC, locationId: LOCATION });

    expect(res.code).toBe(503);
    expect(res.headers['Retry-After']).toBe('120');
    expect(res.body).toEqual({ error: 'Kroger is busy, try again later' });
    expectNoSecrets(res, log);
  });

  it('defaults Retry-After to 60 when Kroger gives none', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    kroger.findLocations.mockRejectedValue(new KrogerError('Kroger request was rate limited (429)', { status: 429 }));
    const res = await get({ zip: '45202' });
    expect(res.code).toBe(503);
    expect(res.headers['Retry-After']).toBe('60');
  });

  it('answers 502 on a Kroger 500', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new KrogerError('Kroger request returned 500', { status: 500 });
    error.headers = { Authorization: `Bearer ${APP_TOKEN}` };
    kroger.getProductAtLocation.mockRejectedValue(error);

    const res = await get({ upc: UPC, locationId: LOCATION });

    expect(res.code).toBe(502);
    expect(res.body).toEqual({ error: 'Kroger lookup failed' });
    expect(res.headers['Retry-After']).toBeUndefined();
    expect(log).toHaveBeenCalledWith('Kroger lookup failed:', 'KrogerError', 500, 'Kroger request returned 500');
    expectNoSecrets(res, log);
  });

  it('answers 502 on a network error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    kroger.findLocations.mockRejectedValue(new TypeError('fetch failed'));
    const res = await get({ zip: '45202' });
    expect(res.code).toBe(502);
    expect(res.body).toEqual({ error: 'Kroger lookup failed' });
  });
});

describe('Kroger lookups: the gtin lookup is unchanged', () => {
  it('a gtin query does not reach Kroger', async () => {
    const res = await get({ gtin: '123' });
    expect(res.code).toBe(400);
    expect(res.body).toEqual({ error: 'Enter a barcode of 8, 12, 13 or 14 digits.' });
    expect(kroger.findLocations).not.toHaveBeenCalled();
    expect(kroger.getProductAtLocation).not.toHaveBeenCalled();
  });
});
