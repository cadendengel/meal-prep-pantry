import { describe, it, expect, beforeEach, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { fakeReq, fakeRes, fakeRateLimits } from './handlerFakes.js';

// The real handler, limiter and auth against an in-memory users/passwordResets
// stub and a fake rateLimits collection. bcrypt is stubbed so the file does
// not spend seconds hashing.
const db = vi.hoisted(() => ({ users: [], resets: [], rateLimits: null, getRateLimitsCollection: null }));

vi.mock('../mongodb.js', () => {
  const sameId = (filter) => (doc) => doc._id.toString() === filter._id.toString();

  // As in MongoDB: a 1 keeps only the named fields and _id, a 0 drops them.
  const project = (doc, projection = {}) => {
    const fields = Object.keys(projection);
    const include = fields.some((field) => projection[field] === 1);
    return Object.fromEntries(
      Object.entries(doc).filter(([key]) =>
        include ? key === '_id' || fields.includes(key) : !fields.includes(key)
      )
    );
  };

  const users = {
    async findOne(filter, options) {
      const user = db.users.find(sameId(filter));
      return user ? project(user, options?.projection) : null;
    },
    async findOneAndUpdate(filter, { $set }, options) {
      const user = db.users.find(sameId(filter));
      if (!user) return null;
      Object.assign(user, $set);
      return project(user, options?.projection);
    },
  };

  const resets = {
    async deleteMany({ userId }) {
      const kept = db.resets.filter((record) => record.userId !== userId);
      const deletedCount = db.resets.length - kept.length;
      db.resets.splice(0, db.resets.length, ...kept);
      return { deletedCount };
    },
  };

  return {
    getUsersCollection: async () => users,
    getPasswordResetsCollection: async () => resets,
    // Through db, so every loaded copy of the handler shares one collection.
    getRateLimitsCollection: (...args) => db.getRateLimitsCollection(...args),
  };
});

vi.mock('bcryptjs', () => ({
  default: {
    hash: async (password) => `hash:${password}`,
    compare: async (password, hash) => hash === `hash:${password}`,
  },
}));

// lib/auth.js throws at import without JWT_SECRET.
process.env.JWT_SECRET = 'test-secret';
const { default: changePassword } = await import('../../api/user/password.js');
const { default: profile } = await import('../../api/user/profile.js');

const CURRENT = 'old-password-1';
const NEXT = 'new-password-1';

let userId;
let otherUserId;
let token;

beforeEach(() => {
  // A fresh rateLimits collection per test keeps the counters apart.
  db.rateLimits = fakeRateLimits();
  db.getRateLimitsCollection = vi.fn().mockResolvedValue(db.rateLimits);
  userId = new ObjectId();
  otherUserId = new ObjectId();
  // No passwordChangedAt: a record saved before the field existed.
  db.users.splice(0, db.users.length,
    { _id: userId, name: 'Test', email: 'cook@example.com', password: `hash:${CURRENT}` },
    { _id: otherUserId, name: 'Other', email: 'other@example.com', password: 'hash:other-pass' },
  );
  db.resets.splice(0, db.resets.length,
    { _id: new ObjectId(), userId: userId.toString(), tokenHash: 'a' },
    { _id: new ObjectId(), userId: otherUserId.toString(), tokenHash: 'b' },
  );
  // A full minute old, because authenticateRequest compares whole seconds.
  const iat = Math.floor(Date.now() / 1000) - 60;
  token = jwt.sign({ userId: userId.toString(), iat }, 'test-secret', { expiresIn: '30d' });
});

async function call(handler, { method = 'POST', auth = token, body } = {}) {
  const res = fakeRes();
  await handler(fakeReq({ method, token: auth, body }), res);
  return res;
}

const post = (body, options) => call(changePassword, { body, ...options });
const user = () => db.users.find((u) => u._id.equals(userId));

describe('POST /api/user/password', () => {
  it('answers OPTIONS with 204 and other methods with 405, both with Allow: POST', async () => {
    const options = await call(changePassword, { method: 'OPTIONS' });
    expect(options.code).toBe(204);
    expect(options.headers.Allow).toBe('POST');

    const get = await call(changePassword, { method: 'GET' });
    expect(get.code).toBe(405);
    expect(get.headers.Allow).toBe('POST');
  });

  it('answers 401 without a valid token', async () => {
    expect((await post({ currentPassword: CURRENT, newPassword: NEXT }, { auth: null })).code).toBe(401);
    const bad = await post({ currentPassword: CURRENT, newPassword: NEXT }, { auth: 'not-a-jwt' });
    expect(bad.code).toBe(401);
    expect(bad.body).toEqual({ error: 'Unauthorized' });
  });

  it.each([
    [{}, 'Current and new password are required'],
    [{ currentPassword: CURRENT }, 'Current and new password are required'],
    [{ currentPassword: 123456, newPassword: NEXT }, 'Current and new password are required'],
    [{ currentPassword: CURRENT, newPassword: ['abcdefg'] }, 'Current and new password are required'],
    [{ currentPassword: CURRENT, newPassword: '12345' }, 'Password must be at least 6 characters'],
    [{ currentPassword: CURRENT, newPassword: 'a'.repeat(73) }, 'Password must be 72 bytes or fewer'],
    // 37 two-byte characters: 37 characters, 74 bytes.
    [{ currentPassword: CURRENT, newPassword: 'é'.repeat(37) }, 'Password must be 72 bytes or fewer'],
    [{ currentPassword: CURRENT, newPassword: CURRENT }, 'New password must be different from the current one'],
  ])('rejects %j with 400', async (body, error) => {
    const res = await post(body);
    expect(res.code).toBe(400);
    expect(res.body).toEqual({ error });
    expect(user().password).toBe(`hash:${CURRENT}`);
  });

  it('accepts exactly 72 bytes', async () => {
    const res = await post({ currentPassword: CURRENT, newPassword: 'a'.repeat(72) });
    expect(res.code).toBe(200);
  });

  it('refuses a wrong current password with 400, not 401, and changes nothing', async () => {
    const res = await post({ currentPassword: 'wrong-password', newPassword: NEXT });
    expect(res.code).toBe(400);
    expect(res.body).toEqual({ error: 'Current password is incorrect' });
    expect(user().password).toBe(`hash:${CURRENT}`);
    expect(user()).not.toHaveProperty('passwordChangedAt');
    expect(db.resets).toHaveLength(2);
  });

  it('answers 401 when the account no longer exists', async () => {
    // authenticateRequest itself refuses a token for a missing account, so
    // the handler's own 404 only covers a deletion between the two reads.
    db.users.splice(0, db.users.length);
    const res = await post({ currentPassword: CURRENT, newPassword: NEXT });
    expect(res.code).toBe(401);
  });

  it('stores the new hash and passwordChangedAt, clears only this user\'s reset links', async () => {
    const res = await post({ currentPassword: CURRENT, newPassword: NEXT });

    expect(res.code).toBe(200);
    expect(user().password).toBe(`hash:${NEXT}`);
    const { passwordChangedAt } = user();
    expect(new Date(passwordChangedAt).toISOString()).toBe(passwordChangedAt);
    expect(db.resets.map((r) => r.userId)).toEqual([otherUserId.toString()]);
    expect(user().name).toBe('Test');
  });

  it('returns a fresh token and the user without the password hash', async () => {
    const res = await post({ currentPassword: CURRENT, newPassword: NEXT });

    expect(Object.keys(res.body).sort()).toEqual(['token', 'user']);
    expect(res.body.user).toEqual({ id: userId.toString(), name: 'Test', email: 'cook@example.com' });
    expect(JSON.stringify(res.body)).not.toContain('hash:');
    expect(jwt.verify(res.body.token, 'test-secret').userId).toBe(userId.toString());
  });

  it('the returned token keeps working and the old one is refused', async () => {
    const { body } = await post({ currentPassword: CURRENT, newPassword: NEXT });

    expect((await call(profile, { method: 'GET', auth: body.token })).code).toBe(200);
    expect((await call(profile, { method: 'GET', auth: token })).code).toBe(401);
  });

  it('answers 429 with Retry-After after 10 wrong attempts, even for the right password', async () => {
    for (let i = 0; i < 10; i += 1) {
      const res = await post({ currentPassword: `wrong-${i}`, newPassword: NEXT });
      expect(res.code).toBe(400);
    }

    const limited = await post({ currentPassword: CURRENT, newPassword: NEXT });
    expect(limited.code).toBe(429);
    expect(limited.body).toEqual({ error: 'Too many attempts. Please try again later.' });
    expect(Number(limited.headers['Retry-After'])).toBeGreaterThan(0);
    expect(user().password).toBe(`hash:${CURRENT}`);
  });

  it('a success clears the wrong-attempt count', async () => {
    for (let i = 0; i < 9; i += 1) {
      await post({ currentPassword: `wrong-${i}`, newPassword: NEXT });
    }
    const { body } = await post({ currentPassword: CURRENT, newPassword: NEXT });
    expect(db.rateLimits.docs.has(`change-password:${userId}`)).toBe(false);

    for (let i = 0; i < 10; i += 1) {
      const res = await post({ currentPassword: `wrong-${i}`, newPassword: 'third-pass' }, { auth: body.token });
      expect(res.code).toBe(400);
    }
  });

  it('does not count validation failures', async () => {
    for (let i = 0; i < 12; i += 1) {
      await post({ currentPassword: CURRENT, newPassword: '123' });
    }
    expect((await post({ currentPassword: CURRENT, newPassword: NEXT })).code).toBe(200);
  });

  it('shares the count between serverless instances', async () => {
    // Separately loaded copies, as two serverless instances have.
    vi.resetModules();
    const first = (await import('../../api/user/password.js')).default;
    vi.resetModules();
    const second = (await import('../../api/user/password.js')).default;
    expect(second).not.toBe(first);

    for (let i = 0; i < 5; i += 1) {
      for (const handler of [first, second]) {
        const res = await call(handler, { body: { currentPassword: `wrong-${i}`, newPassword: NEXT } });
        expect(res.code).toBe(400);
        expect(res.body).toEqual({ error: 'Current password is incorrect' });
      }
    }

    for (const handler of [first, second]) {
      const limited = await call(handler, { body: { currentPassword: CURRENT, newPassword: NEXT } });
      expect(limited.code).toBe(429);
      expect(limited.body).toEqual({ error: 'Too many attempts. Please try again later.' });
      expect(Number(limited.headers['Retry-After'])).toBeGreaterThan(0);
    }
    expect(user().password).toBe(`hash:${CURRENT}`);
  });

  it('does not limit another user', async () => {
    for (let i = 0; i < 11; i += 1) {
      await post({ currentPassword: `wrong-${i}`, newPassword: NEXT });
    }
    const otherToken = jwt.sign(
      { userId: otherUserId.toString(), iat: Math.floor(Date.now() / 1000) - 60 },
      'test-secret'
    );
    const res = await post({ currentPassword: 'wrong', newPassword: NEXT }, { auth: otherToken });
    expect(res.code).toBe(400);
  });
});

describe('POST /api/user/password when the rate limit store fails', () => {
  const failure = new Error('connection lost');
  const failing = async () => { throw failure; };

  it.each([
    ['getting the collection', () => db.getRateLimitsCollection.mockRejectedValue(failure)],
    ['counting the attempt', () => { db.rateLimits.findOneAndUpdate = failing; }],
    ['starting a window', () => { db.rateLimits.updateOne = failing; }],
  ])('still checks the password when %s fails', async (_name, breakStore) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      breakStore();

      const wrong = await post({ currentPassword: 'wrong-password', newPassword: NEXT });
      expect(wrong.code).toBe(400);
      expect(wrong.body).toEqual({ error: 'Current password is incorrect' });

      const right = await post({ currentPassword: CURRENT, newPassword: NEXT });
      expect(right.code).toBe(200);
      expect(user().password).toBe(`hash:${NEXT}`);
      expect(consoleError).toHaveBeenCalledWith('Change password rate limit failed:', failure);
    } finally {
      consoleError.mockRestore();
    }
  });

  it('answers 200 with a token when only clearing the count fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      db.rateLimits.deleteOne = failing;

      const res = await post({ currentPassword: CURRENT, newPassword: NEXT });
      expect(res.code).toBe(200);
      expect(res.body.token).toEqual(expect.any(String));
      expect(user().password).toBe(`hash:${NEXT}`);
      expect(consoleError).toHaveBeenCalledWith('Change password rate limit reset failed:', failure);
    } finally {
      consoleError.mockRestore();
    }
  });
});
