import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const db = vi.fn();

vi.mock('mongodb', () => ({
  MongoClient: class {
    connect() {
      return Promise.resolve({ db });
    }
  },
}));

// lib/mongodb.js connects, and throws without a URI, as soon as it is imported.
async function loadGetDatabase() {
  const { getDatabase } = await import('../mongodb.js');
  return getDatabase;
}

describe('getDatabase', () => {
  beforeEach(() => {
    vi.resetModules();
    db.mockReset();
    vi.stubEnv('MONGODB_URI', 'mongodb://stub.invalid:27017');
    // Unset, whatever the shell running the tests has.
    vi.stubEnv('MONGODB_DB', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['unset', undefined, 'mealprep'],
    ['empty', '', 'mealprep'],
    ['only whitespace', '   ', 'mealprep'],
    ['mealprep_staging', 'mealprep_staging', 'mealprep_staging'],
    ['padded with whitespace', ' mealprep_staging\n', 'mealprep_staging'],
  ])('with MONGODB_DB %s', async (_label, value, expected) => {
    vi.stubEnv('MONGODB_DB', value);
    const getDatabase = await loadGetDatabase();

    await getDatabase();

    expect(db.mock.calls).toEqual([[expected]]);
  });

  it('reads MONGODB_DB on each call, not when the module loads', async () => {
    const getDatabase = await loadGetDatabase();
    vi.stubEnv('MONGODB_DB', 'mealprep_staging');

    await getDatabase();

    expect(db.mock.calls).toEqual([['mealprep_staging']]);
  });
});

describe('getProductsCollection', () => {
  beforeEach(() => {
    vi.resetModules();
    db.mockReset();
    vi.stubEnv('MONGODB_URI', 'mongodb://stub.invalid:27017');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns the products collection and creates no index on it', async () => {
    const collections = {};
    const collection = vi.fn((name) => {
      collections[name] ??= { name, createIndex: vi.fn(async () => 'ok') };
      return collections[name];
    });
    db.mockReturnValue({ collection });
    const { getProductsCollection } = await import('../mongodb.js');

    const products = await getProductsCollection();

    expect(products.name).toBe('products');
    expect(products.createIndex).not.toHaveBeenCalled();
  });
});

describe('index setup', () => {
  beforeEach(() => {
    vi.resetModules();
    db.mockReset();
    vi.stubEnv('MONGODB_URI', 'mongodb://stub.invalid:27017');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function captureIndexes() {
    const calls = [];
    const collection = vi.fn((name) => ({
      name,
      createIndex: vi.fn(async (keys, options) => {
        calls.push([name, keys, options]);
        return options.name;
      }),
    }));
    db.mockReturnValue({ collection });
    return calls;
  }

  it('creates the kroger_cache_ttl index and keeps every existing index as it was', async () => {
    const calls = captureIndexes();
    const { getKrogerCacheCollection } = await import('../mongodb.js');

    const cache = await getKrogerCacheCollection();

    expect(cache.name).toBe('krogerCache');
    expect(calls).toEqual([
      ['users', { email: 1 }, { unique: true, name: 'email_unique' }],
      ['meals', { userId: 1, updatedAt: -1 }, { name: 'userId_updatedAt' }],
      ['ingredients', { userId: 1, name: 1 }, { name: 'userId_name' }],
      ['ingredients', { userId: 1, barcode: 1 }, { name: 'userId_barcode' }],
      ['passwordResets', { expiresAt: 1 }, { expireAfterSeconds: 0, name: 'reset_ttl' }],
      ['passwordResets', { tokenHash: 1 }, { name: 'reset_token' }],
      ['rateLimits', { expiresAt: 1 }, { expireAfterSeconds: 0, name: 'rate_limit_ttl' }],
      ['krogerCache', { expiresAt: 1 }, { expireAfterSeconds: 0, name: 'kroger_cache_ttl' }],
    ]);
  });

  it('creates the indexes once per instance', async () => {
    const calls = captureIndexes();
    const { getKrogerCacheCollection, getRateLimitsCollection } = await import('../mongodb.js');

    await getKrogerCacheCollection();
    await getRateLimitsCollection();

    expect(calls).toHaveLength(8);
  });
});
