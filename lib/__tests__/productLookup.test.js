import { describe, it, expect, vi, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lookupProduct, normalizeProduct, SOURCES } from '../productLookup.js';
import { fakeRateLimits } from './handlerFakes.js';

const GTIN = '00036000291452';

const offProduct = (product) => ({
  ok: true,
  status: 200,
  json: async () => ({ status: 1, product }),
});
const status = (code) => ({ ok: code >= 200 && code < 300, status: code, json: async () => ({}) });

const RAW = {
  product_name: ' Peanut Butter ',
  brands: 'Acme, Other',
  code: '0036000291452',
  serving_size: '2 tbsp (32 g)',
  quantity: ' 18 oz ',
  image_front_small_url: 'https://images.openfoodfacts.org/images/products/003/600/029/1452/front_en.200.jpg',
  nutriments: { 'energy-kcal_serving': 190, proteins_serving: 7, carbohydrates_serving: 8, fat_serving: 16 },
};

afterEach(() => {
  delete process.env.OFF_API_BASE;
  delete process.env.FDC_API_KEY;
  delete process.env.FDC_API_BASE;
  delete process.env.UPCITEMDB_API_BASE;
  delete process.env.UPCITEMDB_MAX_PER_MINUTE;
  delete process.env.UPCITEMDB_MAX_PER_DAY;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('SOURCES', () => {
  it('lists Open Food Facts, FoodData Central and UPCitemdb in that order', () => {
    expect(SOURCES.map(({ id, label }) => ({ id, label }))).toEqual([
      { id: 'openfoodfacts', label: 'Open Food Facts' },
      { id: 'usda', label: 'USDA FoodData Central' },
      { id: 'upcitemdb', label: 'UPCitemdb' },
    ]);
  });

  it('labels cached usda and upcitemdb products from SOURCES', () => {
    expect(normalizeProduct({ name: 'A', source: 'usda' }).sourceLabel).toBe('USDA FoodData Central');
    expect(normalizeProduct({ name: 'B', source: 'upcitemdb' }).sourceLabel).toBe('UPCitemdb');
  });
});

describe('Open Food Facts source mapping', () => {
  it('maps a product into the documented shape', async () => {
    const fetchImpl = vi.fn(async () => offProduct(RAW));
    const result = await lookupProduct(GTIN, { fetchImpl });

    expect(result.source).toBe('openfoodfacts');
    expect(result.product).toEqual({
      name: 'Peanut Butter',
      brand: 'Acme',
      barcode: GTIN,
      servingSizeQuantity: 2,
      servingSizeUnit: 'tbsp',
      caloriesPerServing: 190,
      proteinPerServing: 7,
      carbsPerServing: 8,
      fatPerServing: 16,
      perServingSource: 'serving',
      density: expect.any(Number),
      imageUrl: RAW.image_front_small_url,
      packageSize: '18 oz',
      source: 'openfoodfacts',
      sourceLabel: 'Open Food Facts',
      hasNutrition: true,
    });
  });

  it('asks the v2 product URL with the lookup code, the fields and the User-Agent', async () => {
    const fetchImpl = vi.fn(async () => offProduct(RAW));
    await lookupProduct(GTIN, { fetchImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toMatch(/^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\/0036000291452\.json\?fields=/);
    const fields = new URL(url).searchParams.get('fields').split(',');
    expect(fields).toEqual(expect.arrayContaining(['image_front_small_url', 'quantity', 'nutriments']));
    expect(init.headers['User-Agent']).toBe('MealPrepPantry/0.0.1');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('asks for the 14 digits when the GTIN-14 does not start with 0', async () => {
    const fetchImpl = vi.fn(async () => status(404));
    await lookupProduct('10036000291459', { fetchImpl });
    expect(fetchImpl.mock.calls[0][0]).toContain('/product/10036000291459.json');
  });

  it('uses OFF_API_BASE, without its trailing slash', async () => {
    process.env.OFF_API_BASE = 'http://127.0.0.1:9999/';
    const fetchImpl = vi.fn(async () => status(404));
    await lookupProduct(GTIN, { fetchImpl });
    expect(fetchImpl.mock.calls[0][0]).toMatch(/^http:\/\/127\.0\.0\.1:9999\/api\/v2\/product\/0036000291452\.json\?/);
  });

  it('keeps only an https image URL', async () => {
    const http = await lookupProduct(GTIN, {
      fetchImpl: async () => offProduct({ ...RAW, image_front_small_url: 'http://images.example/a.jpg' }),
    });
    expect(http.product.imageUrl).toBe('');

    const missing = await lookupProduct(GTIN, {
      fetchImpl: async () => offProduct({ ...RAW, image_front_small_url: undefined }),
    });
    expect(missing.product.imageUrl).toBe('');
  });

  it('gives packageSize as the trimmed quantity text, or empty', async () => {
    const none = await lookupProduct(GTIN, { fetchImpl: async () => offProduct({ ...RAW, quantity: undefined }) });
    expect(none.product.packageSize).toBe('');
    const number = await lookupProduct(GTIN, { fetchImpl: async () => offProduct({ ...RAW, quantity: 500 }) });
    expect(number.product.packageSize).toBe('');
  });

  it('uses the GTIN-14 as the barcode whatever code Open Food Facts sends', async () => {
    const result = await lookupProduct(GTIN, { fetchImpl: async () => offProduct({ ...RAW, code: '36000291452' }) });
    expect(result.product.barcode).toBe(GTIN);
  });

  it('sets hasNutrition false when no macro is a number, and keeps a nameless product', async () => {
    const result = await lookupProduct(GTIN, {
      fetchImpl: async () => offProduct({ code: '0036000291452', nutriments: {} }),
    });
    expect(result.product.hasNutrition).toBe(false);
    expect(result.product.name).toBe('');
    expect(result.product.perServingSource).toBeNull();
    expect(result.product.servingSizeQuantity).toBeNull();
  });

  it('sets hasNutrition true when only one macro is known', async () => {
    const result = await lookupProduct(GTIN, {
      fetchImpl: async () => offProduct({ nutriments: { proteins_100g: 0 } }),
    });
    expect(result.product.proteinPerServing).toBe(0);
    expect(result.product.hasNutrition).toBe(true);
  });
});

describe('lookupProduct outcomes', () => {
  it.each([
    ['a 404', async () => status(404)],
    ['status 0', async () => ({ ok: true, status: 200, json: async () => ({ status: 0 }) })],
    ['no product node', async () => ({ ok: true, status: 200, json: async () => ({ status: 1 }) })],
  ])('reports not_found for %s', async (_, fetchImpl) => {
    expect(await lookupProduct(GTIN, { fetchImpl })).toEqual({ product: null, reason: 'not_found' });
  });

  it.each([
    ['a 500', async () => status(500)],
    ['a 503', async () => status(503)],
    ['a 429', async () => status(429)],
    ['a network error', async () => { throw new TypeError('fetch failed'); }],
    ['invalid JSON', async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad'); } })],
  ])('reports unavailable for %s', async (_, fetchImpl) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await lookupProduct(GTIN, { fetchImpl })).toEqual({ product: null, reason: 'unavailable' });
  });

  it('aborts a request that hangs after 5 seconds and reports unavailable', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchImpl = vi.fn((url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }));

    const pending = lookupProduct(GTIN, { fetchImpl });
    await vi.advanceTimersByTimeAsync(4999);
    expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ product: null, reason: 'unavailable' });
  });
});

describe('normalizeProduct', () => {
  it('returns null for a non-object', () => {
    expect(normalizeProduct(null)).toBeNull();
    expect(normalizeProduct('x')).toBeNull();
    expect(normalizeProduct([])).toBeNull();
  });

  it('fills an older product with defaults and recomputes hasNutrition', () => {
    const product = normalizeProduct({ name: 'Oats', caloriesPerServing: 150, hasNutrition: false }, GTIN);
    expect(product).toMatchObject({
      name: 'Oats', brand: '', barcode: GTIN, imageUrl: '', packageSize: '', perServingSource: '100g',
      proteinPerServing: null, source: 'openfoodfacts', sourceLabel: 'Open Food Facts', hasNutrition: true,
    });
  });
});

// ---------------------------------------------------------------------------
// FoodData Central and UPCitemdb
// ---------------------------------------------------------------------------

const KEY = 'fdc-secret-key-0123456789';
const json = (body) => ({ ok: true, status: 200, json: async () => body });

const fdcFood = (overrides = {}) => ({
  fdcId: 1,
  description: 'CREAMY PEANUT BUTTER',
  gtinUpc: '036000291452',
  brandName: 'STORE BRAND',
  brandOwner: 'Store Inc.',
  packageWeight: '16 oz/454 g',
  servingSize: 28,
  servingSizeUnit: 'g',
  foodNutrients: [
    { nutrientId: 1008, value: 600 },
    { nutrientId: 1003, value: 25 },
    { nutrientId: 1005, value: 21.4 },
    { nutrientId: 1004, value: 50 },
  ],
  ...overrides,
});

const upcItem = (overrides = {}) => ({
  title: 'Store Creamy Peanut Butter',
  brand: 'Store',
  size: '16 oz',
  images: ['http://img.example/a.jpg', 'https://img.example/b.jpg'],
  ...overrides,
});

// Routes each request by host: off, fdc and upc are responses or functions.
function router({ off = status(404), fdc = json({ foods: [] }), upc = json({ items: [] }) } = {}) {
  const pick = (value, url) => (typeof value === 'function' ? value(url) : value);
  return vi.fn(async (url) => {
    if (url.includes('openfoodfacts.org')) return pick(off, url);
    if (url.includes('api.nal.usda.gov')) return pick(fdc, url);
    if (url.includes('upcitemdb.com')) return pick(upc, url);
    throw new Error(`unexpected request ${url}`);
  });
}
const callsTo = (fetchImpl, host) => fetchImpl.mock.calls.filter(([url]) => url.includes(host));

describe('usda: FoodData Central source', () => {
  it('usda: scales per-100 g values to a 28 g serving when Open Food Facts misses', async () => {
    process.env.FDC_API_KEY = KEY;
    const fetchImpl = router({ fdc: json({ foods: [fdcFood()] }) });

    const result = await lookupProduct(GTIN, { fetchImpl });

    expect(result.source).toBe('usda');
    expect(result.product).toEqual({
      name: 'CREAMY PEANUT BUTTER',
      brand: 'STORE BRAND',
      barcode: GTIN,
      servingSizeQuantity: 28,
      servingSizeUnit: 'g',
      caloriesPerServing: 168,
      proteinPerServing: 7,
      carbsPerServing: 6,
      fatPerServing: 14,
      perServingSource: 'serving',
      density: null,
      imageUrl: '',
      packageSize: '16 oz/454 g',
      source: 'usda',
      sourceLabel: 'USDA FoodData Central',
      hasNutrition: true,
    });
    const [url] = callsTo(fetchImpl, 'api.nal.usda.gov')[0];
    expect(url).toBe(`https://api.nal.usda.gov/fdc/v1/foods/search?query=036000291452&dataType=Branded&pageSize=5&api_key=${KEY}`);
  });

  it('usda: rounds scaled values to 1 decimal and reads nutrient.id and amount', async () => {
    process.env.FDC_API_KEY = KEY;
    const food = fdcFood({
      servingSize: 15, servingSizeUnit: 'MLT', brandName: '',
      foodNutrients: [{ nutrient: { id: 1008 }, amount: 333 }, { nutrient: { id: 1003 }, amount: 1.1 }],
    });
    const result = await lookupProduct(GTIN, { fetchImpl: router({ fdc: json({ foods: [food] }) }) });
    expect(result.product).toMatchObject({
      brand: 'Store Inc.', servingSizeQuantity: 15, servingSizeUnit: 'ml', caloriesPerServing: 50,
      proteinPerServing: 0.2, carbsPerServing: null, fatPerServing: null, perServingSource: 'serving',
    });
  });

  it("usda: returns per-100 g values when servingSizeUnit is 'ONZ'", async () => {
    process.env.FDC_API_KEY = KEY;
    const food = fdcFood({ servingSize: 1, servingSizeUnit: 'ONZ', packageWeight: undefined });
    const result = await lookupProduct(GTIN, { fetchImpl: router({ fdc: json({ foods: [food] }) }) });
    expect(result.product).toMatchObject({
      servingSizeQuantity: 100, servingSizeUnit: 'g', caloriesPerServing: 600, proteinPerServing: 25,
      carbsPerServing: 21.4, fatPerServing: 50, perServingSource: '100g', packageSize: '',
    });
  });

  it('usda: takes the first food whose gtinUpc is the same GTIN-14, not the first result', async () => {
    process.env.FDC_API_KEY = KEY;
    const foods = [fdcFood({ gtinUpc: '012345678905', description: 'OTHER' }), fdcFood({ gtinUpc: '0036000291452' })];
    const result = await lookupProduct(GTIN, { fetchImpl: router({ fdc: json({ foods }) }) });
    expect(result.product.name).toBe('CREAMY PEANUT BUTTER');
  });

  it('usda: a search with no matching gtinUpc is not found', async () => {
    process.env.FDC_API_KEY = KEY;
    const fetchImpl = router({ fdc: json({ foods: [fdcFood({ gtinUpc: '012345678905' })] }) });
    expect(await lookupProduct(GTIN, { fetchImpl })).toEqual({ product: null, reason: 'not_found' });
  });

  it('usda: uses FDC_API_BASE without its trailing slash', async () => {
    process.env.FDC_API_KEY = KEY;
    process.env.FDC_API_BASE = 'http://127.0.0.1:9998/';
    const fetchImpl = vi.fn(async (url) => (url.startsWith('http://127.0.0.1:9998/') ? json({ foods: [fdcFood()] }) : status(404)));
    const result = await lookupProduct(GTIN, { fetchImpl });
    expect(result.source).toBe('usda');
    expect(fetchImpl.mock.calls[1][0]).toMatch(/^http:\/\/127\.0\.0\.1:9998\/fdc\/v1\/foods\/search\?/);
  });

  it('without FDC_API_KEY: makes no request to api.nal.usda.gov and asks UPCitemdb after Open Food Facts', async () => {
    process.env.FDC_API_KEY = '   ';
    const fetchImpl = router({ fdc: json({ foods: [fdcFood()] }), upc: json({ items: [upcItem()] }) });

    const result = await lookupProduct(GTIN, { fetchImpl, rateLimits: fakeRateLimits() });

    expect(callsTo(fetchImpl, 'api.nal.usda.gov')).toHaveLength(0);
    expect(fetchImpl.mock.calls.map(([url]) => new URL(url).host)).toEqual(['world.openfoodfacts.org', 'api.upcitemdb.com']);
    expect(result.source).toBe('upcitemdb');
  });

  it.each([
    ['a 500', async () => status(500)],
    ['a network error', async () => { throw Object.assign(new TypeError(`fetch failed for https://api.nal.usda.gov/?api_key=${KEY}`), { cause: new Error(KEY) }); }],
    ['a timeout', async () => { throw Object.assign(new Error(`aborted ${KEY}`), { name: 'AbortError' }); }],
  ])('key: never appears in the thrown error or console output on %s', async (_, fdc) => {
    process.env.FDC_API_KEY = KEY;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // The error FoodData Central's adapter throws.
    const fdcSource = SOURCES.find((s) => s.id === 'usda');
    const error = await fdcSource.fetch(GTIN, { fetchImpl: vi.fn(fdc) }).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error.cause).toBeUndefined();
    for (const part of [error.message, error.stack, String(error)]) {
      expect(part).not.toContain(KEY);
      expect(part).not.toContain('api_key');
    }

    // What lookupProduct logs and answers.
    const result = await lookupProduct(GTIN, { fetchImpl: router({ fdc }) });
    expect(result).toEqual({ product: null, reason: 'unavailable' });
    expect(log).toHaveBeenCalled();
    const output = JSON.stringify([...log.mock.calls, ...warn.mock.calls].map((args) => args.map(String)));
    expect(output).not.toContain(KEY);
    expect(output).not.toContain('fdc-secret');
    expect(output).not.toContain('api_key');
    expect(JSON.stringify(result)).not.toContain(KEY);
  });
});

describe('upcitemdb: UPCitemdb source', () => {
  it('upcitemdb: is used only after Open Food Facts and FoodData Central both miss', async () => {
    process.env.FDC_API_KEY = KEY;
    const fetchImpl = router({ upc: json({ items: [upcItem()] }) });

    const result = await lookupProduct(GTIN, { fetchImpl, rateLimits: fakeRateLimits() });

    expect(fetchImpl.mock.calls.map(([url]) => new URL(url).host))
      .toEqual(['world.openfoodfacts.org', 'api.nal.usda.gov', 'api.upcitemdb.com']);
    expect(fetchImpl.mock.calls[2][0]).toBe('https://api.upcitemdb.com/prod/trial/lookup?upc=036000291452');
    expect(result).toEqual({
      source: 'upcitemdb',
      product: {
        name: 'Store Creamy Peanut Butter', brand: 'Store', barcode: GTIN, servingSizeQuantity: null, servingSizeUnit: '',
        caloriesPerServing: null, proteinPerServing: null, carbsPerServing: null, fatPerServing: null,
        perServingSource: '100g', density: null, imageUrl: 'https://img.example/b.jpg', packageSize: '16 oz',
        source: 'upcitemdb', sourceLabel: 'UPCitemdb', hasNutrition: false,
      },
    });
  });

  it('upcitemdb: is not asked when Open Food Facts has a product with nutrition', async () => {
    const fetchImpl = router({ off: offProduct(RAW), upc: json({ items: [upcItem()] }) });
    await lookupProduct(GTIN, { fetchImpl, rateLimits: fakeRateLimits() });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('upcitemdb: sends the 13-digit EAN for a GTIN-14 starting with a single 0, and uses UPCITEMDB_API_BASE', async () => {
    process.env.UPCITEMDB_API_BASE = 'http://127.0.0.1:9997/';
    const fetchImpl = vi.fn(async () => status(404));
    await lookupProduct('04006381333931', { fetchImpl, rateLimits: fakeRateLimits() });
    expect(fetchImpl.mock.calls[1][0]).toBe('http://127.0.0.1:9997/prod/trial/lookup?upc=4006381333931');
  });

  it('upcitemdb: an empty items list or a 400 INVALID_UPC is not found', async () => {
    expect(await lookupProduct(GTIN, { fetchImpl: router(), rateLimits: fakeRateLimits() }))
      .toEqual({ product: null, reason: 'not_found' });
    expect(await lookupProduct(GTIN, { fetchImpl: router({ upc: status(400) }), rateLimits: fakeRateLimits() }))
      .toEqual({ product: null, reason: 'not_found' });
  });

  it('upcitemdb: the 7th call within a minute is not made and the answer is unavailable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const rateLimits = fakeRateLimits();
    const fetchImpl = router();
    const now = new Date();
    const results = [];
    for (let i = 0; i < 7; i += 1) {
      results.push(await lookupProduct(GTIN, { fetchImpl, rateLimits, now: new Date(now.getTime() + i * 1000) }));
    }

    expect(callsTo(fetchImpl, 'upcitemdb.com')).toHaveLength(6);
    expect(results.slice(0, 6).every((r) => r.reason === 'not_found')).toBe(true);
    expect(results[6]).toEqual({ product: null, reason: 'unavailable' });
    // The blocked call did not use up the daily quota.
    expect(rateLimits.docs.get('upcitemdb:day').count).toBe(6);
  });

  it('upcitemdb: the 101st call in a day is not made and the answer is unavailable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const rateLimits = fakeRateLimits({ _id: 'upcitemdb:day', count: 100, expiresAt: new Date(Date.now() + 3600e3) });
    const fetchImpl = router({ upc: json({ items: [upcItem()] }) });

    const result = await lookupProduct(GTIN, { fetchImpl, rateLimits });

    expect(callsTo(fetchImpl, 'upcitemdb.com')).toHaveLength(0);
    expect(result).toEqual({ product: null, reason: 'unavailable' });
  });

  // UPCitemdb calls made by `count` lookups a second apart, and the last answer.
  async function lookUpTimes(count, rateLimits = fakeRateLimits()) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchImpl = vi.fn(async () => status(404));
    const now = Date.now();
    let last;
    for (let i = 0; i < count; i += 1) {
      last = await lookupProduct(GTIN, { fetchImpl, rateLimits, now: new Date(now + i * 1000) });
    }
    return { calls: callsTo(fetchImpl, '/prod/trial/lookup').length, last, rateLimits };
  }
  const dayFull = () => fakeRateLimits({ _id: 'upcitemdb:day', count: 100, expiresAt: new Date(Date.now() + 3600e3) });
  const STUB_BASE = 'http://127.0.0.1:9997';

  it('upcitemdb: a raised minute limit allows that many calls, counted in both windows', async () => {
    process.env.UPCITEMDB_API_BASE = STUB_BASE;
    process.env.UPCITEMDB_MAX_PER_MINUTE = '8';

    const { calls, last, rateLimits } = await lookUpTimes(9);

    expect(calls).toBe(8);
    expect(last).toEqual({ product: null, reason: 'unavailable' });
    expect(rateLimits.docs.get('upcitemdb:minute').count).toBeGreaterThanOrEqual(8);
    expect(rateLimits.docs.get('upcitemdb:day').count).toBe(8);
  });

  it('upcitemdb: a raised day limit allows the 101st call but not the 102nd', async () => {
    process.env.UPCITEMDB_API_BASE = STUB_BASE;
    process.env.UPCITEMDB_MAX_PER_DAY = '101';

    const { calls, last, rateLimits } = await lookUpTimes(2, dayFull());

    expect(calls).toBe(1);
    expect(last).toEqual({ product: null, reason: 'unavailable' });
    expect(rateLimits.docs.get('upcitemdb:minute').count).toBe(2);
  });

  it.each([
    ['UPCITEMDB_API_BASE is unset', undefined, '100000'],
    ['UPCITEMDB_API_BASE is blank', '  ', '100000'],
    ['the override is unset', STUB_BASE, undefined],
    ['the override is blank', STUB_BASE, '  '],
    ["the override is '0'", STUB_BASE, '0'],
    ["the override is '-1'", STUB_BASE, '-1'],
    ["the override is '1.5'", STUB_BASE, '1.5'],
    ["the override is 'abc'", STUB_BASE, 'abc'],
  ])('upcitemdb: the limits stay 6 a minute and 100 a day when %s', async (_, base, override) => {
    if (base !== undefined) process.env.UPCITEMDB_API_BASE = base;
    if (override !== undefined) {
      process.env.UPCITEMDB_MAX_PER_MINUTE = override;
      process.env.UPCITEMDB_MAX_PER_DAY = override;
    }

    const minute = await lookUpTimes(7);
    expect(minute.calls).toBe(6);
    expect(minute.last).toEqual({ product: null, reason: 'unavailable' });

    const day = await lookUpTimes(1, dayFull());
    expect(day.calls).toBe(0);
    expect(day.last).toEqual({ product: null, reason: 'unavailable' });
  });

  it('upcitemdb: a 429 is unavailable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await lookupProduct(GTIN, { fetchImpl: router({ upc: status(429) }), rateLimits: fakeRateLimits() });
    expect(result).toEqual({ product: null, reason: 'unavailable' });
  });
});

describe('lookupProduct: combining sources', () => {
  it("usda: an Open Food Facts product without nutrition plus an FDC product with nutrition returns FDC's numbers with Open Food Facts' image", async () => {
    process.env.FDC_API_KEY = KEY;
    const off = offProduct({ product_name: 'Peanut Butter', image_front_small_url: RAW.image_front_small_url, nutriments: {} });
    const fetchImpl = router({ off, fdc: json({ foods: [fdcFood({ packageWeight: '' })] }), upc: json({ items: [upcItem()] }) });

    const result = await lookupProduct(GTIN, { fetchImpl, rateLimits: fakeRateLimits() });

    expect(result.source).toBe('usda');
    expect(result.product).toMatchObject({
      name: 'CREAMY PEANUT BUTTER', source: 'usda', sourceLabel: 'USDA FoodData Central',
      caloriesPerServing: 168, hasNutrition: true, imageUrl: RAW.image_front_small_url, packageSize: '',
    });
    // FoodData Central had nutrition, so UPCitemdb was not asked.
    expect(callsTo(fetchImpl, 'upcitemdb.com')).toHaveLength(0);
  });

  it('returns the first product found, filled from later ones, when none has nutrition', async () => {
    const off = offProduct({ product_name: 'Peanut Butter', nutriments: {} });
    const fetchImpl = router({ off, upc: json({ items: [upcItem()] }) });
    const result = await lookupProduct(GTIN, { fetchImpl, rateLimits: fakeRateLimits() });
    expect(result.source).toBe('openfoodfacts');
    expect(result.product).toMatchObject({
      name: 'Peanut Butter', brand: 'Store', imageUrl: 'https://img.example/b.jpg', packageSize: '16 oz',
      source: 'openfoodfacts', hasNutrition: false,
    });
  });

  it('returns a nutrition-less product found before a source that failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const off = offProduct({ product_name: 'Peanut Butter', nutriments: {} });
    const result = await lookupProduct(GTIN, { fetchImpl: router({ off, upc: status(429) }), rateLimits: fakeRateLimits() });
    expect(result).toMatchObject({ source: 'openfoodfacts', product: { name: 'Peanut Butter' } });
  });

  it('asks the next source when Open Food Facts fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    process.env.FDC_API_KEY = KEY;
    const result = await lookupProduct(GTIN, { fetchImpl: router({ off: status(503), fdc: json({ foods: [fdcFood()] }) }) });
    expect(result.source).toBe('usda');
  });
});

describe('loading in plain Node', () => {
  // Vercel runs api/product.js in plain Node, where import.meta.env is
  // undefined. Vitest defines it, so only a separate Node process catches a
  // module (such as src/utils/api.js, through foodFacts.js) that reads it.
  it('imports lib/productLookup.js without Vite', () => {
    const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
    expect(() => execFileSync(
      process.execPath,
      ['--input-type=module', '-e', "await import('./lib/productLookup.js')"],
      { cwd: repoRoot, stdio: 'pipe' },
    )).not.toThrow();
  });
});
