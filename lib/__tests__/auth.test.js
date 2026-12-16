import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';

// The users collection is a stub: each test controls what findOne returns,
// so no MONGODB_URI or database is needed.
const { findOne, getUsersCollection } = vi.hoisted(() => {
  const findOne = vi.fn();
  return { findOne, getUsersCollection: vi.fn(async () => ({ findOne })) };
});

vi.mock('../mongodb.js', () => ({ getUsersCollection }));

const SECRET = 'test-secret';
let savedSecret;

beforeEach(() => {
  savedSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = SECRET;
  vi.resetModules();
  findOne.mockReset();
  getUsersCollection.mockClear();
});

afterEach(() => {
  if (savedSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = savedSecret;
});

// lib/auth.js throws at import without JWT_SECRET, so it is imported after
// the secret is set.
const load = () => import('../auth.js');

// An hour ago, in whole seconds, so the 30-day tokens are not expired.
const base = Math.floor(Date.now() / 1000) - 3600;
const userId = new ObjectId().toString();

const sign = (payload, secret = SECRET) => jwt.sign(payload, secret, { expiresIn: '30d' });
const request = (token) => ({ headers: { authorization: `Bearer ${token}` } });
const iso = (ms) => new Date(ms).toISOString();

async function check(token, user) {
  findOne.mockResolvedValue(user);
  const { authenticateRequest } = await load();
  return authenticateRequest(request(token));
}

describe('authenticateRequest: password reset (AC-1, AC-2)', () => {
  it('rejects a token issued 1000 seconds before the reset', async () => {
    const token = sign({ userId, iat: base - 1000 });
    expect(await check(token, { _id: userId, passwordChangedAt: iso(base * 1000) })).toBeNull();
  });

  it('accepts a token issued in the same second as the reset', async () => {
    // Reset at hh:mm:ss.900, token issued at hh:mm:ss: the token the reset returns.
    const token = sign({ userId, iat: base });
    expect(await check(token, { _id: userId, passwordChangedAt: iso(base * 1000 + 900) })).toBe(userId);
  });

  it('accepts a token issued after the reset', async () => {
    const token = sign({ userId, iat: base + 5 });
    expect(await check(token, { _id: userId, passwordChangedAt: iso(base * 1000 + 900) })).toBe(userId);
  });

  it('applies the same rule when passwordChangedAt is a Date', async () => {
    const changedAt = new Date(base * 1000 + 900);
    expect(await check(sign({ userId, iat: base - 1 }), { passwordChangedAt: changedAt })).toBeNull();
    expect(await check(sign({ userId, iat: base }), { passwordChangedAt: changedAt })).toBe(userId);
  });

  it('rejects a token without iat when the account has a reset time', async () => {
    const token = jwt.sign({ userId }, SECRET, { noTimestamp: true });
    expect(await check(token, { passwordChangedAt: iso(base * 1000) })).toBeNull();
  });
});

describe('authenticateRequest: records without a reset (AC-3)', () => {
  const token = () => sign({ userId, iat: base });

  it('accepts the token when passwordChangedAt is missing', async () => {
    expect(await check(token(), { _id: userId })).toBe(userId);
  });

  it('accepts the token when passwordChangedAt is null', async () => {
    expect(await check(token(), { _id: userId, passwordChangedAt: null })).toBe(userId);
  });

  it('accepts the token when passwordChangedAt is not a date', async () => {
    expect(await check(token(), { _id: userId, passwordChangedAt: 'not-a-date' })).toBe(userId);
  });

  it('accepts the token when passwordChangedAt is an invalid Date', async () => {
    expect(await check(token(), { _id: userId, passwordChangedAt: new Date('nope') })).toBe(userId);
  });
});

describe('authenticateRequest: bad tokens and missing users (AC-4)', () => {
  it('rejects a request without an Authorization header', async () => {
    const { authenticateRequest } = await load();
    expect(await authenticateRequest({ headers: {} })).toBeNull();
    expect(findOne).not.toHaveBeenCalled();
  });

  it('rejects a token signed with another secret', async () => {
    const token = sign({ userId, iat: base }, 'another-secret');
    expect(await check(token, { _id: userId })).toBeNull();
    expect(findOne).not.toHaveBeenCalled();
  });

  it('rejects a token whose userId is not an ObjectId without querying', async () => {
    const token = sign({ userId: 'abc', iat: base });
    expect(await check(token, { _id: 'abc' })).toBeNull();
    expect(findOne).not.toHaveBeenCalled();
  });

  it('rejects a token whose userId is not a string without querying', async () => {
    const token = sign({ userId: 12345, iat: base });
    expect(await check(token, { _id: 12345 })).toBeNull();
    expect(findOne).not.toHaveBeenCalled();
  });

  it('rejects a valid token whose user no longer exists', async () => {
    expect(await check(sign({ userId, iat: base }), null)).toBeNull();
    expect(findOne).toHaveBeenCalledTimes(1);
  });
});

describe('authenticateRequest: the users lookup', () => {
  it('reads only passwordChangedAt by _id', async () => {
    await check(sign({ userId, iat: base }), { _id: userId });
    expect(findOne).toHaveBeenCalledWith(
      { _id: expect.any(ObjectId) },
      { projection: { passwordChangedAt: 1 } }
    );
    expect(findOne.mock.calls[0][0]._id.toString()).toBe(userId);
  });

  it('throws a database error to the caller', async () => {
    findOne.mockRejectedValue(new Error('db down'));
    const { authenticateRequest } = await load();
    await expect(authenticateRequest(request(sign({ userId, iat: base })))).rejects.toThrow('db down');
  });
});
