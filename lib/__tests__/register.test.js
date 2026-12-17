import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ObjectId } from 'mongodb';

// The per-IP sign-up limit. The limiter is the real one; the database is a
// stub, and bcrypt is stubbed so the file does not spend seconds hashing.
const db = vi.hoisted(() => ({
  findOne: vi.fn(),
  insertOne: vi.fn(),
  getRateLimitsCollection: vi.fn(),
}));

vi.mock('../mongodb.js', () => ({
  getUsersCollection: async () => ({ findOne: db.findOne, insertOne: db.insertOne }),
  getRateLimitsCollection: db.getRateLimitsCollection,
}));
vi.mock('bcryptjs', () => ({ default: { hash: async () => 'hashed' } }));

const LIMITED = { error: 'Too many sign-up attempts. Please try again later.' };

// Just the two calls consumeWindow makes.
function fakeRateLimits() {
  const docs = new Map();
  return {
    docs,
    async findOneAndUpdate({ _id, expiresAt }, { $inc }) {
      const doc = docs.get(_id);
      if (!doc || !(doc.expiresAt > expiresAt.$gt)) return null;
      doc.count += $inc.count;
      return { ...doc };
    },
    async updateOne({ _id }, { $set }) {
      docs.set(_id, { _id, ...$set });
    },
  };
}

let rateLimits;
let handler;
let emailCounter = 0;

beforeEach(async () => {
  // lib/auth.js throws at import without JWT_SECRET.
  vi.stubEnv('JWT_SECRET', 'test-secret');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.resetModules();

  rateLimits = fakeRateLimits();
  db.getRateLimitsCollection.mockReset().mockResolvedValue(rateLimits);
  db.findOne.mockReset().mockResolvedValue(null);
  db.insertOne.mockReset().mockImplementation(async () => ({ insertedId: new ObjectId() }));
  handler = (await import('../../api/auth/register.js')).default;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function validBody() {
  emailCounter += 1;
  return { name: 'Cook', email: `cook${emailCounter}@example.com`, password: 'secret-123' };
}

async function post(body, ip = '198.51.100.7') {
  const res = {
    status: vi.fn(function status() { return this; }),
    json: vi.fn(function json() { return this; }),
    setHeader: vi.fn(),
    end: vi.fn(),
  };
  await handler({ method: 'POST', body, headers: { 'x-forwarded-for': ip } }, res);
  res.code = res.status.mock.calls.at(-1)?.[0];
  return res;
}

describe('registration limit per client IP', () => {
  it('allows 10 attempts from one IP, duplicates included, and answers the 11th with 429', async () => {
    for (let i = 0; i < 10; i += 1) {
      // Every third attempt is a duplicate: a 409 counts too.
      db.findOne.mockResolvedValueOnce(i % 3 === 2 ? { _id: new ObjectId() } : null);
      const res = await post(validBody());
      expect([201, 409]).toContain(res.code);
    }
    expect(db.findOne).toHaveBeenCalledTimes(10);

    const res = await post(validBody());

    expect(res.code).toBe(429);
    expect(res.json).toHaveBeenCalledWith(LIMITED);
    const retryAfter = res.setHeader.mock.calls.find(([name]) => name === 'Retry-After');
    expect(retryAfter).toEqual(['Retry-After', '3600']);
    const seconds = Number(retryAfter[1]);
    expect(seconds).toBeGreaterThanOrEqual(1);
    expect(seconds).toBeLessThanOrEqual(3600);
    // The limited attempt never reaches the duplicate check.
    expect(db.findOne).toHaveBeenCalledTimes(10);
    expect([...rateLimits.docs.keys()]).toEqual(['register:198.51.100.7']);
  });

  it('counts the hour from the first attempt', async () => {
    for (let i = 0; i < 10; i += 1) await post(validBody());

    vi.advanceTimersByTime(20 * 60 * 1000);
    const limited = await post(validBody());
    expect(limited.code).toBe(429);
    expect(limited.setHeader).toHaveBeenCalledWith('Retry-After', '2400');

    vi.advanceTimersByTime(40 * 60 * 1000 + 1);
    expect((await post(validBody())).code).toBe(201);
  });

  it('does not count invalid payloads, and leaves other IPs alone', async () => {
    const invalid = [
      {},
      { name: 'Cook', email: 'cook@example.com' },
      { name: 'Cook', email: 'cook@example.com', password: '123' },
      { name: 'Cook', email: 'not-an-email', password: 'secret-123' },
      { name: '   ', email: 'cook@example.com', password: 'secret-123' },
    ];
    for (const body of invalid) {
      expect((await post(body)).code).toBe(400);
    }
    for (let i = 0; i < 10; i += 1) {
      expect((await post(validBody())).code).toBe(201);
    }
    expect((await post(validBody())).code).toBe(429);

    const other = await post(validBody(), '198.51.100.8');
    expect(other.code).toBe(201);
  });

  it('still registers when the limiter fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.getRateLimitsCollection.mockRejectedValue(new Error('connection lost'));

    const res = await post(validBody());

    expect(res.code).toBe(201);
    expect(consoleError).toHaveBeenCalledWith('Registration rate limit failed:', expect.any(Error));
  });

  it('still registers when consumeWindow throws', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    rateLimits.findOneAndUpdate = async () => { throw new Error('write failed'); };

    const res = await post(validBody());

    expect(res.code).toBe(201);
    expect(consoleError).toHaveBeenCalledWith('Registration rate limit failed:', expect.any(Error));
  });
});
