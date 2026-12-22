import { describe, it, expect, beforeEach, vi } from 'vitest';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { fakeReq, fakeRes, fakeRecords } from './handlerFakes.js';

// A password reset followed by a protected handler: the real reset-password and
// profile handlers share one in-memory database, so what the reset stores is
// what the next request is checked against.
const db = vi.hoisted(() => ({ users: [], resets: [] }));

vi.mock('../mongodb.js', () => ({
  getUsersCollection: async () => fakeRecords(db.users),
  getPasswordResetsCollection: async () => fakeRecords(db.resets),
}));

// lib/auth.js throws at import without JWT_SECRET.
process.env.JWT_SECRET = 'test-secret';
const { default: resetPassword } = await import('../../api/auth/reset-password.js');
const { default: profile } = await import('../../api/user/profile.js');

const EMAIL = 'cook@example.com';
const RESET_TOKEN = 'reset-token-abc';

let oldToken;

beforeEach(() => {
  const userId = new ObjectId();
  // No passwordChangedAt: the account has never reset its password.
  db.users.splice(0, db.users.length, {
    _id: userId,
    name: 'Test',
    email: EMAIL,
    password: 'stored-hash',
  });
  db.resets.splice(0, db.resets.length, {
    _id: new ObjectId(),
    userId: userId.toString(),
    tokenHash: crypto.createHash('sha256').update(RESET_TOKEN).digest('hex'),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  // A full minute old, because authenticateRequest compares whole seconds.
  const iat = Math.floor(Date.now() / 1000) - 60;
  oldToken = jwt.sign({ userId: userId.toString(), iat }, 'test-secret', { expiresIn: '30d' });
});

async function call(handler, { method, token, body }) {
  const res = fakeRes();
  await handler(fakeReq({ method, token, body }), res);
  return res;
}

const getProfile = (token) => call(profile, { method: 'GET', token });
const reset = () =>
  call(resetPassword, { method: 'POST', body: { token: RESET_TOKEN, password: 'new-password-1' } });

describe('sessions around a password reset', () => {
  it('accepts a session token before the password is reset', async () => {
    const res = await getProfile(oldToken);

    expect(res.code).toBe(200);
    expect(res.body.user.email).toBe(EMAIL);
  });

  it('stores passwordChangedAt and consumes the reset token on reset', async () => {
    const res = await reset();

    expect(res.code).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    const { passwordChangedAt } = db.users[0];
    expect(passwordChangedAt).toEqual(expect.any(String));
    expect(new Date(passwordChangedAt).toISOString()).toBe(passwordChangedAt);
    expect(db.resets).toEqual([]);
  });

  it('answers 401 to the old token on GET and PUT after the reset', async () => {
    expect((await reset()).code).toBe(200);

    const read = await getProfile(oldToken);
    expect(read.code).toBe(401);
    expect(read.body.error).toBe('Unauthorized');

    const write = await call(profile, { method: 'PUT', token: oldToken, body: { name: 'Changed' } });
    expect(write.code).toBe(401);
    expect(write.body.error).toBe('Unauthorized');
    expect(db.users[0].name).toBe('Test');
  });

  it('accepts the new token the reset returned', async () => {
    const { body } = await reset();

    const res = await getProfile(body.token);

    expect(res.code).toBe(200);
    expect(res.body.user.email).toBe(EMAIL);
  });
});
