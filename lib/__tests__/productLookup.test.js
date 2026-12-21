import { describe, it, expect, vi, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lookupProduct, normalizeProduct, SOURCES } from '../productLookup.js';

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
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('SOURCES', () => {
  it('lists Open Food Facts first with its id and label', () => {
    expect(SOURCES.map(({ id, label }) => ({ id, label }))).toEqual([{ id: 'openfoodfacts', label: 'Open Food Facts' }]);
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
