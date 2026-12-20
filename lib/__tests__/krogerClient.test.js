import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  KrogerError,
  findLocations,
  getAppToken,
  getProductAtLocation,
  isKrogerConfigured,
  productIdCandidates,
  resetKrogerTokenCache,
} from '../kroger.js';

const CLIENT_ID = 'test-client-id';
const CLIENT_KEY = 'super-secret-client-key-xyz';
const TOKEN = 'tok-abc-123-secret';
const BASIC = `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_KEY}`).toString('base64')}`;
const BASE = 'https://api.kroger.test';

function json(body, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function tokenAnswer(token = TOKEN, expiresIn = 1800) {
  return json({ access_token: token, expires_in: expiresIn, token_type: 'bearer' });
}

/**
 * A fake fetch driven by a handler(url, init) that returns a Response. Every
 * call is recorded in fake.calls.
 */
function makeFetch(handler) {
  const calls = [];
  const fake = vi.fn(async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init, calls);
  });
  fake.calls = calls;
  return fake;
}

const tokenCalls = (fake) => fake.calls.filter((c) => c.url.endsWith('/v1/connect/oauth2/token'));

let logSpies;
const savedEnv = {};

beforeEach(() => {
  for (const name of ['KROGER_CLIENT_ID', 'KROGER_CLIENT_SECRET', 'KROGER_API_BASE']) {
    savedEnv[name] = process.env[name];
  }
  process.env.KROGER_CLIENT_ID = CLIENT_ID;
  process.env.KROGER_CLIENT_SECRET = CLIENT_KEY;
  process.env.KROGER_API_BASE = BASE;
  resetKrogerTokenCache();
  logSpies = ['log', 'warn', 'error'].map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
});

afterEach(() => {
  // AC-6: nothing sensitive reached a log line during the test.
  const logged = JSON.stringify(logSpies.flatMap((spy) => spy.mock.calls.map((args) => args.map(String))));
  expect(logged).not.toContain(CLIENT_KEY);
  expect(logged).not.toContain(TOKEN);
  expect(logged).not.toContain('Basic ');
  vi.restoreAllMocks();
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  resetKrogerTokenCache();
});

describe('isKrogerConfigured', () => {
  it.each([
    ['id unset', undefined, CLIENT_KEY, false],
    ['key unset', CLIENT_ID, undefined, false],
    ['id empty', '', CLIENT_KEY, false],
    ['key empty', CLIENT_ID, '', false],
    ['id spaces', '   ', CLIENT_KEY, false],
    ['key spaces', CLIENT_ID, ' \t ', false],
    ['both set', CLIENT_ID, CLIENT_KEY, true],
  ])('%s', (_label, id, key, expected) => {
    if (id === undefined) delete process.env.KROGER_CLIENT_ID;
    else process.env.KROGER_CLIENT_ID = id;
    if (key === undefined) delete process.env.KROGER_CLIENT_SECRET;
    else process.env.KROGER_CLIENT_SECRET = key;
    expect(isKrogerConfigured()).toBe(expected);
  });

  it('getAppToken refuses to call out when not configured', async () => {
    delete process.env.KROGER_CLIENT_SECRET;
    const fake = makeFetch(() => tokenAnswer());
    await expect(getAppToken({ fetchImpl: fake })).rejects.toBeInstanceOf(KrogerError);
    expect(fake).not.toHaveBeenCalled();
  });
});

describe('getAppToken', () => {
  it('POSTs the client-credentials form with Basic auth', async () => {
    const fake = makeFetch(() => tokenAnswer());
    const token = await getAppToken({ fetchImpl: fake });
    expect(token).toBe(TOKEN);

    expect(fake.calls).toHaveLength(1);
    const { url, init } = fake.calls[0];
    expect(url).toBe(`${BASE}/v1/connect/oauth2/token`);
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe(BASIC);
    expect(init.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    const form = new URLSearchParams(init.body);
    expect(form.get('grant_type')).toBe('client_credentials');
    expect(form.get('scope')).toBe('product.compact');
  });

  it('uses https://api.kroger.com when KROGER_API_BASE is unset', async () => {
    delete process.env.KROGER_API_BASE;
    const fake = makeFetch(() => tokenAnswer());
    await getAppToken({ fetchImpl: fake });
    expect(fake.calls[0].url).toBe('https://api.kroger.com/v1/connect/oauth2/token');
  });

  it('reuses the token until 60 seconds before it expires, then refreshes', async () => {
    let t = 1_000_000;
    const now = () => t;
    const fake = makeFetch((url) =>
      url.endsWith('/oauth2/token') ? tokenAnswer(tokenCalls(fake).length === 1 ? TOKEN : 'second-token', 1800) : json({ data: [] }),
    );

    await findLocations('45202', { fetchImpl: fake, now });
    t += 1_000; // 1 s later
    await findLocations('45202', { fetchImpl: fake, now });
    expect(tokenCalls(fake)).toHaveLength(1);

    t = 1_000_000 + (1800 - 61) * 1000; // 1 s before the refresh point
    await findLocations('45202', { fetchImpl: fake, now });
    expect(tokenCalls(fake)).toHaveLength(1);

    t = 1_000_000 + (1800 - 60) * 1000; // 60 s before expiry
    await findLocations('45202', { fetchImpl: fake, now });
    expect(tokenCalls(fake)).toHaveLength(2);

    const dataCalls = fake.calls.filter((c) => c.url.includes('/v1/locations'));
    expect(dataCalls[3].init.headers.Authorization).toBe('Bearer second-token');
  });

  it('shares one token request between calls that start together', async () => {
    const fake = makeFetch(() => tokenAnswer());
    const [a, b] = await Promise.all([getAppToken({ fetchImpl: fake }), getAppToken({ fetchImpl: fake })]);
    expect(a).toBe(TOKEN);
    expect(b).toBe(TOKEN);
    expect(fake.calls).toHaveLength(1);
  });

  it('throws a KrogerError with the status when the token request fails, without the key', async () => {
    const fake = makeFetch(() => json({ error: 'invalid_client' }, { status: 401 }));
    const error = await getAppToken({ fetchImpl: fake }).catch((e) => e);
    expect(error).toBeInstanceOf(KrogerError);
    expect(error.status).toBe(401);
    expect(error.message).not.toContain(CLIENT_KEY);
    expect(fake.calls).toHaveLength(1);
  });
});

describe('findLocations', () => {
  const answer = {
    data: [
      {
        locationId: '01400943',
        chain: 'KROGER',
        name: 'Kroger - Fountain Square',
        address: { addressLine1: '1 Main St', city: 'Cincinnati', state: 'OH', zipCode: '45202' },
      },
      { locationId: '01400999', chain: 'RALPHS' },
    ],
  };

  it('calls the Locations endpoint with the bearer token and maps the stores', async () => {
    const fake = makeFetch((url) => (url.endsWith('/oauth2/token') ? tokenAnswer() : json(answer)));
    const stores = await findLocations('45202', { fetchImpl: fake });

    const call = fake.calls.find((c) => c.url.includes('/v1/locations'));
    expect(call.url).toBe(`${BASE}/v1/locations?filter.zipCode.near=45202&filter.limit=10`);
    expect(call.init.method).toBe('GET');
    expect(call.init.headers.Authorization).toBe(`Bearer ${TOKEN}`);

    expect(stores).toEqual([
      {
        locationId: '01400943',
        chain: 'KROGER',
        name: 'Kroger - Fountain Square',
        address: '1 Main St',
        city: 'Cincinnati',
        state: 'OH',
        zipCode: '45202',
      },
      { locationId: '01400999', chain: 'RALPHS', name: '', address: '', city: '', state: '', zipCode: '' },
    ]);
  });

  it('returns an empty array when Kroger sends no data', async () => {
    const fake = makeFetch((url) => (url.endsWith('/oauth2/token') ? tokenAnswer() : json({})));
    expect(await findLocations('45202', { fetchImpl: fake })).toEqual([]);
  });
});

describe('getProductAtLocation', () => {
  const UPC = '0001111060903';

  function productAnswer(price, extra = {}) {
    return {
      data: {
        productId: '0001111060903',
        description: 'Kroger 2% Reduced Fat Milk',
        brand: 'Kroger',
        items: [
          { itemId: '0001111060903', size: '1 gal', inventory: { stockLevel: 'HIGH' }, price, ...extra },
        ],
      },
    };
  }

  const serve = (productHandler) =>
    makeFetch((url, init, calls) => (url.endsWith('/oauth2/token') ? tokenAnswer() : productHandler(url, init, calls)));

  it('returns the description and the regular and promo price', async () => {
    const fake = serve(() => json(productAnswer({ regular: 3.49, promo: 2.99 })));
    const result = await getProductAtLocation(UPC, '01400943', { fetchImpl: fake });
    expect(result).toEqual({
      found: true,
      productId: '0001111060903',
      description: 'Kroger 2% Reduced Fat Milk',
      brand: 'Kroger',
      size: '1 gal',
      regularPrice: 3.49,
      promoPrice: 2.99,
      inStock: true,
    });
    const call = fake.calls.find((c) => c.url.includes('/v1/products/'));
    expect(call.url).toMatch(/\/v1\/products\/\d{13}\?filter\.locationId=01400943$/);
    expect(call.init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it.each([
    ['promo 0', { regular: 3.49, promo: 0 }],
    ['promo missing', { regular: 3.49 }],
  ])('gives promoPrice null for %s', async (_label, price) => {
    const fake = serve(() => json(productAnswer(price)));
    const result = await getProductAtLocation(UPC, '01400943', { fetchImpl: fake });
    expect(result.found).toBe(true);
    expect(result.regularPrice).toBe(3.49);
    expect(result.promoPrice).toBeNull();
  });

  it('gives null prices and inStock when the item has none', async () => {
    const fake = serve(() =>
      json({ data: { productId: '0001111060903', description: 'Milk', items: [{ inventory: { stockLevel: 'TEMPORARILY_OUT_OF_STOCK' } }] } }),
    );
    const result = await getProductAtLocation(UPC, '01400943', { fetchImpl: fake });
    expect(result).toMatchObject({ found: true, regularPrice: null, promoPrice: null, inStock: false, brand: '', size: '' });
  });

  it('tries the code without its check digit first, then the full code after a 404', async () => {
    const fake = serve((url) => (url.includes('/products/0000111106090?') ? json({}, { status: 404 }) : json(productAnswer({ regular: 1 }))));
    const result = await getProductAtLocation(UPC, '01400943', { fetchImpl: fake });
    expect(result.found).toBe(true);
    const ids = fake.calls.filter((c) => c.url.includes('/v1/products/')).map((c) => c.url.match(/products\/(\d+)/)[1]);
    expect(ids).toEqual(['0000111106090', '0001111060903']);
  });

  it('pads a 12-digit UPC-A to 13 digits in both forms', () => {
    expect(productIdCandidates('011110609030')).toEqual(['0001111060903', '0011110609030']);
  });

  it('returns {found: false} when both productIds give 404', async () => {
    const fake = serve(() => json({}, { status: 404 }));
    const result = await getProductAtLocation(UPC, '01400943', { fetchImpl: fake });
    expect(result).toEqual({ found: false });
    expect(fake.calls.filter((c) => c.url.includes('/v1/products/'))).toHaveLength(2);
  });

  it('returns {found: false} when the product has no item at that location', async () => {
    const fake = serve(() => json({ data: { productId: '0001111060903', description: 'Milk', items: [] } }));
    expect(await getProductAtLocation(UPC, '01400943', { fetchImpl: fake })).toEqual({ found: false });
  });

  it('returns {found: false} without a request for a code that is not digits', async () => {
    const fake = serve(() => json({}));
    expect(await getProductAtLocation('abc', '01400943', { fetchImpl: fake })).toEqual({ found: false });
    expect(fake.calls).toHaveLength(0);
  });
});

describe('errors', () => {
  it('throws KrogerError with status 429 and retryAfterSeconds from Retry-After', async () => {
    const fake = makeFetch((url) =>
      url.endsWith('/oauth2/token') ? tokenAnswer() : json({}, { status: 429, headers: { 'Retry-After': '120' } }),
    );
    const error = await getProductAtLocation('0001111060903', '01400943', { fetchImpl: fake }).catch((e) => e);
    expect(error).toBeInstanceOf(KrogerError);
    expect(error.status).toBe(429);
    expect(error.retryAfterSeconds).toBe(120);
    // A 429 is not retried against the second productId.
    expect(fake.calls.filter((c) => c.url.includes('/v1/products/'))).toHaveLength(1);
  });

  it('leaves retryAfterSeconds unset for a 429 without the header', async () => {
    const fake = makeFetch((url) => (url.endsWith('/oauth2/token') ? tokenAnswer() : json({}, { status: 429 })));
    const error = await findLocations('45202', { fetchImpl: fake }).catch((e) => e);
    expect(error.status).toBe(429);
    expect(error.retryAfterSeconds).toBeUndefined();
  });

  it('throws KrogerError for a 500 and for a 404 on Locations', async () => {
    for (const status of [500, 404]) {
      resetKrogerTokenCache();
      const fake = makeFetch((url) => (url.endsWith('/oauth2/token') ? tokenAnswer() : json({}, { status })));
      const error = await findLocations('45202', { fetchImpl: fake }).catch((e) => e);
      expect(error).toBeInstanceOf(KrogerError);
      expect(error.status).toBe(status);
    }
  });

  it('on a 401 clears the token, fetches a new one and retries once', async () => {
    let dataCalls = 0;
    const fake = makeFetch((url) => {
      if (url.endsWith('/oauth2/token')) return tokenAnswer(tokenCalls(fake).length === 1 ? 'old-token' : 'new-token');
      dataCalls += 1;
      return dataCalls === 1 ? json({}, { status: 401 }) : json({ data: [{ locationId: '1' }] });
    });
    const stores = await findLocations('45202', { fetchImpl: fake });
    expect(stores).toHaveLength(1);
    expect(tokenCalls(fake)).toHaveLength(2);
    const sent = fake.calls.filter((c) => c.url.includes('/v1/locations')).map((c) => c.init.headers.Authorization);
    expect(sent).toEqual(['Bearer old-token', 'Bearer new-token']);
  });

  it('throws after a second 401 instead of looping', async () => {
    const fake = makeFetch((url) => (url.endsWith('/oauth2/token') ? tokenAnswer() : json({}, { status: 401 })));
    const error = await findLocations('45202', { fetchImpl: fake }).catch((e) => e);
    expect(error).toBeInstanceOf(KrogerError);
    expect(error.status).toBe(401);
    expect(fake.calls.filter((c) => c.url.includes('/v1/locations'))).toHaveLength(2);
  });

  it('never puts the key, token or Authorization header in an error message', async () => {
    const fake = makeFetch((url) => (url.endsWith('/oauth2/token') ? tokenAnswer() : json({}, { status: 500 })));
    const error = await findLocations('45202', { fetchImpl: fake }).catch((e) => e);
    const text = `${error.message} ${JSON.stringify(error)}`;
    expect(text).not.toContain(CLIENT_KEY);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain('Basic ');
    expect(text).not.toContain('Bearer');
  });
});
