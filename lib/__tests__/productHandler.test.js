import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { fakeReq, fakeRes, fakeProducts, fakeRateLimits } from './handlerFakes.js';

// GET /api/product with a fake users collection for auth, a fake products
// cache, fake rateLimits counters and a stubbed global fetch, so nothing
// reaches a real source. FDC_API_KEY is unset, so FoodData Central is skipped
// and an Open Food Facts miss goes on to UPCitemdb.
const db = vi.hoisted(() => ({ users: [], products: null, rateLimits: null }));

vi.mock('../mongodb.js', () => ({
  getUsersCollection: async () => ({
    async findOne(filter) {
      return db.users.find((user) => user._id.toString() === filter._id.toString()) ?? null;
    },
  }),
  getProductsCollection: async () => db.products,
  getRateLimitsCollection: async () => db.rateLimits,
}));

// lib/auth.js throws at import without JWT_SECRET.
process.env.JWT_SECRET = 'test-secret';
const { default: handler } = await import('../../api/product.js');

const GTIN = '00036000291452';
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days) => new Date(Date.now() - days * DAY);

const RAW = {
  product_name: 'Peanut Butter',
  brands: 'Acme',
  code: '0036000291452',
  quantity: '18 oz',
  image_front_small_url: 'https://images.openfoodfacts.org/front.200.jpg',
  nutriments: { 'energy-kcal_100g': 588, proteins_100g: 25, carbohydrates_100g: 20, fat_100g: 50 },
};
const found = (product = RAW) => ({ ok: true, status: 200, json: async () => ({ status: 1, product }) });
const status = (code) => ({ ok: code < 300, status: code, json: async () => ({}) });
const abortError = () => Object.assign(new Error('This operation was aborted'), { name: 'AbortError' });

const storedProduct = {
  name: 'Old Peanut Butter', brand: 'Acme', barcode: GTIN, servingSizeQuantity: 100, servingSizeUnit: 'g',
  caloriesPerServing: 580, proteinPerServing: 24, carbsPerServing: 21, fatPerServing: 49,
  perServingSource: '100g', density: null, imageUrl: 'https://images.example/old.jpg', packageSize: '16 oz',
  source: 'openfoodfacts', sourceLabel: 'Open Food Facts', hasNutrition: true,
};

let token;
let fetchMock;

async function get(gtin, { withToken = true, method = 'GET' } = {}) {
  const res = fakeRes();
  const query = gtin === undefined ? {} : { gtin };
  await handler(fakeReq({ method, token: withToken ? token : undefined, query }), res);
  return res;
}

beforeEach(() => {
  const me = new ObjectId();
  db.users = [{ _id: me, name: 'Cook' }];
  db.products = fakeProducts();
  db.rateLimits = fakeRateLimits();
  token = jwt.sign({ userId: me.toString() }, 'test-secret', { expiresIn: '1h' });
  fetchMock = vi.fn(async () => found());
  vi.stubGlobal('fetch', fetchMock);
  delete process.env.OFF_API_BASE;
  delete process.env.FDC_API_KEY;
  delete process.env.UPCITEMDB_API_BASE;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GET /api/product: methods and auth', () => {
  it('answers OPTIONS with 204 and Allow GET', async () => {
    const res = fakeRes();
    await handler(fakeReq({ method: 'OPTIONS' }), res);
    expect(res.code).toBe(204);
    expect(res.headers.Allow).toBe('GET');
  });

  it.each(['POST', 'PUT', 'DELETE'])('answers %s with 405', async (method) => {
    const res = await get(GTIN, { method });
    expect(res.code).toBe(405);
    expect(res.headers.Allow).toBe('GET');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 401 without a token', async () => {
    const res = await get('0036000291452', { withToken: false });
    expect(res.code).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 401 with a bad token', async () => {
    const res = fakeRes();
    await handler(fakeReq({ method: 'GET', token: 'not-a-jwt', query: { gtin: GTIN } }), res);
    expect(res.code).toBe(401);
  });
});

describe('GET /api/product: validation', () => {
  it.each([['123'], ['abc'], [undefined], [''], ['12345678901']])('answers 400 for gtin %j', async (gtin) => {
    const res = await get(gtin);
    expect(res.code).toBe(400);
    expect(res.body).toEqual({ error: 'Enter a barcode of 8, 12, 13 or 14 digits.' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 400 for a bad check digit', async () => {
    const res = await get('9999999999993');
    expect(res.code).toBe(400);
    expect(res.body).toEqual({
      error: 'The check digit of 9999999999993 is wrong. Check the number on the package and try again.',
    });
    expect(db.products.calls).toEqual([]);
  });

  it('reads the first value of an array query', async () => {
    const res = await get(['0036000291452', 'junk']);
    expect(res.code).toBe(200);
    expect(res.body.gtin).toBe(GTIN);
  });
});

describe('GET /api/product: cache', () => {
  it('a cache miss calls Open Food Facts once and stores the product', async () => {
    const res = await get('0036000291452');

    expect(res.code).toBe(200);
    expect(res.body).toMatchObject({ gtin: GTIN, source: 'openfoodfacts', cached: false, stale: false, reason: null });
    expect(res.body.product).toMatchObject({
      name: 'Peanut Butter', barcode: GTIN, imageUrl: RAW.image_front_small_url, packageSize: '18 oz',
      source: 'openfoodfacts', sourceLabel: 'Open Food Facts', hasNutrition: true, perServingSource: '100g',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\/0036000291452\.json\?fields=.*image_front_small_url/);
    expect(init.headers['User-Agent']).toBe('MealPrepPantry/0.0.1');

    const doc = db.products.docs.get(GTIN);
    expect(doc).toMatchObject({ _id: GTIN, product: res.body.product, source: 'openfoodfacts', reason: null });
    expect(doc.fetchedAt).toBeInstanceOf(Date);
    const write = db.products.calls.find((call) => call.op === 'updateOne');
    expect(write.options).toEqual({ upsert: true });
  });

  it('a second call within 30 days comes from the cache without calling fetch', async () => {
    const first = await get('0036000291452');
    // The 12-digit form of the same product shares the document.
    const second = await get('036000291452');

    expect(second.code).toBe(200);
    expect(second.body).toMatchObject({ gtin: GTIN, cached: true, stale: false, reason: null, source: 'openfoodfacts' });
    expect(second.body.product).toEqual(first.body.product);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(db.products.docs.size).toBe(1);
  });

  it('serves a 29-day-old cached product without calling fetch', async () => {
    db.products = fakeProducts({ _id: GTIN, product: storedProduct, source: 'openfoodfacts', reason: null, fetchedAt: daysAgo(29) });
    const res = await get(GTIN);
    expect(res.body).toMatchObject({ cached: true, stale: false, product: { name: 'Old Peanut Butter' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refetches a 31-day-old cached product and stores the new one', async () => {
    db.products = fakeProducts({ _id: GTIN, product: storedProduct, source: 'openfoodfacts', reason: null, fetchedAt: daysAgo(31) });
    const res = await get(GTIN);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.body).toMatchObject({ cached: false, stale: false, product: { name: 'Peanut Butter' } });
    const doc = db.products.docs.get(GTIN);
    expect(doc.product.name).toBe('Peanut Butter');
    expect(Date.now() - doc.fetchedAt.getTime()).toBeLessThan(60_000);
  });

  it('stores a not-found and serves it from the cache for 1 day', async () => {
    fetchMock.mockResolvedValue(status(404));
    const first = await get(GTIN);
    expect(first.code).toBe(200);
    expect(first.body).toEqual({ gtin: GTIN, product: null, source: null, cached: false, stale: false, reason: 'not_found' });
    expect(db.products.docs.get(GTIN)).toMatchObject({ product: null, source: null, reason: 'not_found' });

    const second = await get(GTIN);
    expect(second.body).toEqual({ gtin: GTIN, product: null, source: null, cached: true, stale: false, reason: 'not_found' });
    // Open Food Facts, then UPCitemdb; the second answer comes from the cache.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('asks again once a stored not-found is more than 1 day old', async () => {
    db.products = fakeProducts({ _id: GTIN, product: null, source: null, reason: 'not_found', fetchedAt: daysAgo(1.01) });
    const res = await get(GTIN);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.body).toMatchObject({ cached: false, product: { name: 'Peanut Butter' } });
    expect(db.products.docs.get(GTIN).reason).toBeNull();
  });

  it('does not store a 503 and answers unavailable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockResolvedValue(status(503));
    const res = await get(GTIN);

    expect(res.code).toBe(200);
    expect(res.body).toEqual({ gtin: GTIN, product: null, source: null, cached: false, stale: false, reason: 'unavailable' });
    expect(db.products.docs.size).toBe(0);
    expect(db.products.calls.some((call) => call.op === 'updateOne')).toBe(false);

    // Nothing was cached, so the next call asks again (Open Food Facts and
    // UPCitemdb each time).
    await get(GTIN);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('answers 500 and logs when the database fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.products.failNext = true;
    const res = await get(GTIN);
    expect(res.code).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
    expect(log).toHaveBeenCalledWith('Product API error:', expect.any(Error));
  });
});

describe('GET /api/product: stale', () => {
  it('serves a stale product with stale: true when Open Food Facts times out', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchedAt = daysAgo(31);
    db.products = fakeProducts({ _id: GTIN, product: storedProduct, source: 'openfoodfacts', reason: null, fetchedAt });
    fetchMock.mockRejectedValue(abortError());

    const res = await get(GTIN);

    // Open Food Facts and UPCitemdb both time out.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.code).toBe(200);
    expect(res.body).toEqual({ gtin: GTIN, product: storedProduct, source: 'openfoodfacts', cached: true, stale: true, reason: null });
    // The old document is kept as it was.
    expect(db.products.docs.get(GTIN).fetchedAt).toEqual(fetchedAt);
    expect(db.products.calls.some((call) => call.op === 'updateOne')).toBe(false);
  });

  it('answers unavailable for a stale not-found when Open Food Facts is down', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.products = fakeProducts({ _id: GTIN, product: null, source: null, reason: 'not_found', fetchedAt: daysAgo(2) });
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const res = await get(GTIN);
    expect(res.body).toMatchObject({ product: null, cached: false, stale: false, reason: 'unavailable' });
  });
});

describe('GET /api/product: older document', () => {
  it('serves an older document missing reason, stale and imageUrl with defaults', async () => {
    const { imageUrl, packageSize, hasNutrition, sourceLabel, perServingSource, ...older } = storedProduct;
    db.products = fakeProducts({ _id: GTIN, product: older, source: 'openfoodfacts', fetchedAt: daysAgo(3) });

    const res = await get(GTIN);

    expect(res.code).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.body).toMatchObject({ cached: true, stale: false, reason: null });
    expect(res.body.product).toMatchObject({
      imageUrl: '', packageSize: '', hasNutrition: true, sourceLabel: 'Open Food Facts', perServingSource: '100g',
    });
  });

  it('computes hasNutrition false for an older document with no macros', async () => {
    db.products = fakeProducts({ _id: GTIN, product: { name: 'Water', hasNutrition: true }, fetchedAt: daysAgo(1) });
    const res = await get(GTIN);
    expect(res.body.product).toMatchObject({ name: 'Water', barcode: GTIN, imageUrl: '', hasNutrition: false, source: 'openfoodfacts' });
    expect(res.body.source).toBe('openfoodfacts');
  });

  it('refetches an older document with no fetchedAt instead of throwing', async () => {
    db.products = fakeProducts({ _id: GTIN, product: { name: 'No date' } });
    const res = await get(GTIN);
    expect(res.code).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.body.product.name).toBe('Peanut Butter');
  });

  it('reads a fetchedAt stored as a string', async () => {
    db.products = fakeProducts({ _id: GTIN, product: storedProduct, fetchedAt: daysAgo(2).toISOString() });
    const res = await get(GTIN);
    expect(res.body.cached).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('GET /api/product: more sources', () => {
  it('asks UPCitemdb after an Open Food Facts miss, counts the call and caches its product', async () => {
    fetchMock.mockImplementation(async (url) => (url.includes('upcitemdb.com')
      ? { ok: true, status: 200, json: async () => ({ items: [{ title: 'Store Peanut Butter', brand: 'Store', size: '16 oz', images: ['https://img.example/pb.jpg'] }] }) }
      : status(404)));

    const res = await get(GTIN);

    expect(res.body).toMatchObject({ source: 'upcitemdb', cached: false, reason: null });
    expect(res.body.product).toMatchObject({
      name: 'Store Peanut Butter', source: 'upcitemdb', sourceLabel: 'UPCitemdb', hasNutrition: false,
    });
    expect(fetchMock.mock.calls[1][0]).toBe('https://api.upcitemdb.com/prod/trial/lookup?upc=036000291452');
    expect(db.rateLimits.docs.get('upcitemdb:minute').count).toBe(1);
    expect(db.rateLimits.docs.get('upcitemdb:day').count).toBe(1);
    expect(db.products.docs.get(GTIN)).toMatchObject({ source: 'upcitemdb', reason: null });
  });
});
