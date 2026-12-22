import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ObjectId } from 'mongodb';
import { MAX_PASSWORD_BYTES } from '../passwordRules.js';
import { fakeReq, fakeRes, fakeRateLimits } from './handlerFakes.js';

// The per-IP sign-up limit and the refused sign-ups. The limiter is the real one; the database is a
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
  const res = fakeRes();
  await handler(fakeReq({ body, ip }), res);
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

describe('registration requests that create no account', () => {
  it.each([
    ['OPTIONS', 204, undefined],
    ['GET', 405, { error: 'Method not allowed' }],
  ])('answers %s with %i and Allow: POST', async (method, code, body) => {
    const res = fakeRes();
    await handler(fakeReq({ method }), res);

    expect(res.code).toBe(code);
    expect(res.headers.Allow).toBe('POST');
    expect(res.body).toEqual(body);
    expect(db.insertOne).not.toHaveBeenCalled();
  });

  const REQUIRED = 'Name, email, and password are required';
  const TEXT = 'Name, email, and password must be text';

  it.each([
    ['a missing name', { name: undefined }, REQUIRED],
    ['a missing email', { email: undefined }, REQUIRED],
    ['a missing password', { password: undefined }, REQUIRED],
    ['a non-text name', { name: 12345 }, TEXT],
    ['a non-text email', { email: { $ne: null } }, TEXT],
    ['a non-text password', { password: 12345678 }, TEXT],
    [
      'a password too long in bytes but not in characters',
      { password: 'é'.repeat(MAX_PASSWORD_BYTES / 2 + 1) },
      `Password must be ${MAX_PASSWORD_BYTES} bytes or fewer`,
    ],
  ])('answers 400 to %s', async (_name, fields, error) => {
    const res = await post({ ...validBody(), ...fields });

    expect(res.code).toBe(400);
    expect(res.body).toEqual({ error });
    expect(db.insertOne).not.toHaveBeenCalled();
  });

  it('answers 400 without a body', async () => {
    const res = await post(undefined);

    expect(res.code).toBe(400);
    expect(res.body).toEqual({ error: REQUIRED });
    expect(db.insertOne).not.toHaveBeenCalled();
  });

  it('answers 409 when a simultaneous sign-up wins the unique index', async () => {
    db.insertOne.mockRejectedValue(Object.assign(new Error('E11000 duplicate key'), { code: 11000 }));

    const res = await post(validBody());

    expect(res.code).toBe(409);
    expect(res.body).toEqual({ error: 'Email already exists' });
  });

  it('answers 500 when the insert fails for another reason', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('connection lost');
    db.insertOne.mockRejectedValue(failure);

    const res = await post(validBody());

    expect(res.code).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
    expect(consoleError).toHaveBeenCalledWith('Registration error:', failure);
  });
});
