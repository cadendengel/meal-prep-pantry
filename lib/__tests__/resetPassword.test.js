import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { ObjectId } from 'mongodb';
import { MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES } from '../passwordRules.js';
import { fakeReq, fakeRes, fakeRateLimits } from './handlerFakes.js';

// The real forgot-password and reset-password handlers against one in-memory
// database, so a test can assert what is stored after each request. Reads
// return copies, as a database does.
const db = { users: [], resets: [], rateLimits: null };
const sendMail = vi.fn();
const waitUntil = vi.fn();

const sameId = (filter) => (doc) => filter._id.equals(doc._id);

const users = {
  async findOne({ email }) {
    const user = db.users.find((doc) => doc.email === email);
    return user ? { ...user } : null;
  },
  async findOneAndUpdate(filter, { $set }, { projection = {} } = {}) {
    const user = db.users.find(sameId(filter));
    if (!user) return null;
    Object.assign(user, $set);
    return Object.fromEntries(Object.entries(user).filter(([key]) => projection[key] !== 0));
  },
};

const resets = {
  async findOne({ tokenHash }) {
    const record = db.resets.find((doc) => doc.tokenHash === tokenHash);
    return record ? { ...record } : null;
  },
  async insertOne(doc) {
    const _id = new ObjectId();
    db.resets.push({ ...doc, _id });
    return { insertedId: _id };
  },
  async deleteOne(filter) {
    const index = db.resets.findIndex(sameId(filter));
    if (index === -1) return { deletedCount: 0 };
    db.resets.splice(index, 1);
    return { deletedCount: 1 };
  },
  async deleteMany({ userId }) {
    const before = db.resets.length;
    db.resets = db.resets.filter((doc) => doc.userId !== userId);
    return { deletedCount: before - db.resets.length };
  },
};

vi.mock('../mongodb.js', () => ({
  getUsersCollection: async () => users,
  getPasswordResetsCollection: async () => resets,
  getRateLimitsCollection: async () => db.rateLimits,
}));
vi.mock('../mailer.js', () => ({ sendMail: (mail) => sendMail(mail) }));
vi.mock('@vercel/functions', () => ({ waitUntil: (promise) => waitUntil(promise) }));

// lib/auth.js throws at import without JWT_SECRET.
process.env.JWT_SECRET = 'test-secret';
const { default: forgotPassword } = await import('../../api/auth/forgot-password.js');
const { default: resetPassword } = await import('../../api/auth/reset-password.js');

const EMAIL = 'cook@example.com';
const OLD_PASSWORD = 'old-password-1';
const NEW_PASSWORD = 'new-password-1';
const OLD_HASH = bcrypt.hashSync(OLD_PASSWORD, 4);
const OLD_CHANGED_AT = '2025-01-01T00:00:00.000Z';
const TOKEN = 'reset-token-abc';
const REFUSED = { error: 'This reset link is invalid or has expired.' };

let user;
let consoleError;

beforeEach(() => {
  vi.stubEnv('VERCEL_ENV', '');
  vi.stubEnv('APP_ORIGIN', '');
  user = {
    _id: new ObjectId(),
    name: 'Cook',
    email: EMAIL,
    password: OLD_HASH,
    passwordChangedAt: OLD_CHANGED_AT,
  };
  db.users = [user];
  db.resets = [];
  db.rateLimits = fakeRateLimits();
  sendMail.mockReset().mockResolvedValue({ sent: true });
  waitUntil.mockReset();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function call(handler, options) {
  const res = fakeRes();
  await handler(fakeReq({ host: 'localhost:3210', ...options }), res);
  return res;
}

const reset = (token, password = NEW_PASSWORD) =>
  call(resetPassword, { body: { token, password } });

// Stores a live reset record for TOKEN, as forgot-password would.
function seedLink(overrides = {}) {
  const record = {
    _id: new ObjectId(),
    userId: user._id.toString(),
    tokenHash: crypto.createHash('sha256').update(TOKEN).digest('hex'),
    expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    ...overrides,
  };
  db.resets.push(record);
  return record;
}

function expectRefused(res) {
  expect(res.code).toBe(400);
  expect(res.body).toEqual(REFUSED);
}

function expectPasswordUnchanged() {
  expect(user.password).toBe(OLD_HASH);
  expect(user.passwordChangedAt).toBe(OLD_CHANGED_AT);
}

describe('a good reset link', () => {
  it('sets the new password from the emailed link and consumes the link', async () => {
    await call(forgotPassword, { body: { email: EMAIL } });
    await Promise.all(waitUntil.mock.calls.map(([promise]) => promise));
    expect(db.resets).toHaveLength(1);
    const [, token] = sendMail.mock.calls[0][0].text.match(/token=([\w-]+)/);

    const res = await reset(token);

    expect(res.code).toBe(200);
    expect(res.body).toEqual({
      token: expect.any(String),
      user: { id: user._id.toString(), name: 'Cook', email: EMAIL },
    });
    expect(await bcrypt.compare(NEW_PASSWORD, user.password)).toBe(true);
    expect(await bcrypt.compare(OLD_PASSWORD, user.password)).toBe(false);
    expect(user.passwordChangedAt).not.toBe(OLD_CHANGED_AT);
    expect(db.resets).toEqual([]);
  });
});

describe('a refused reset link', () => {
  it('refuses a token no record matches and keeps the live record of another user', async () => {
    const live = seedLink();

    expectRefused(await reset('some-other-token'));

    expectPasswordUnchanged();
    expect(db.resets).toEqual([live]);
  });

  it('refuses and removes a record that expired in the past', async () => {
    seedLink({ expiresAt: new Date(Date.now() - 1000) });

    expectRefused(await reset(TOKEN));

    expectPasswordUnchanged();
    expect(db.resets).toEqual([]);
  });

  it('refuses and removes a record that expires exactly now', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    seedLink({ expiresAt: new Date('2026-01-01T00:00:00Z') });

    expectRefused(await reset(TOKEN));

    expectPasswordUnchanged();
    expect(db.resets).toEqual([]);
  });

  it('refuses a link that was already used, with another password', async () => {
    seedLink();
    expect((await reset(TOKEN)).code).toBe(200);
    const { password, passwordChangedAt } = user;

    expectRefused(await reset(TOKEN, 'another-password-2'));

    expect(user.password).toBe(password);
    expect(user.passwordChangedAt).toBe(passwordChangedAt);
    expect(await bcrypt.compare(NEW_PASSWORD, user.password)).toBe(true);
  });

  it('refuses and removes a record whose userId is not an ObjectId', async () => {
    seedLink({ userId: 'not-an-object-id' });

    expectRefused(await reset(TOKEN));

    expectPasswordUnchanged();
    expect(db.resets).toEqual([]);
  });

  it('refuses and removes a record whose account no longer exists', async () => {
    seedLink({ userId: new ObjectId().toString() });

    expectRefused(await reset(TOKEN));

    // The only remaining account is someone else's.
    expectPasswordUnchanged();
    expect(db.resets).toEqual([]);
  });
});

describe('one reset link sent twice at the same time', () => {
  it('sets only the password of the request that gets 200', async () => {
    seedLink();
    const passwords = ['first-password-1', 'second-password-2'];

    const answers = await Promise.all(passwords.map((password) => reset(TOKEN, password)));

    expect(answers.map((res) => res.code).sort()).toEqual([200, 400]);
    const winner = answers.findIndex((res) => res.code === 200);
    expectRefused(answers[1 - winner]);
    expect(await bcrypt.compare(passwords[winner], user.password)).toBe(true);
    expect(await bcrypt.compare(passwords[1 - winner], user.password)).toBe(false);
    expect(db.resets).toEqual([]);
  });
});

describe('reset-password input', () => {
  const REQUIRED = 'Token and password are required';
  const multiByte = 'é'.repeat(MAX_PASSWORD_BYTES / 2 + 1);

  it.each([
    ['no body', undefined, REQUIRED],
    ['a missing token', { password: NEW_PASSWORD }, REQUIRED],
    ['a non-string token', { token: { $ne: null }, password: NEW_PASSWORD }, REQUIRED],
    ['a missing password', { token: TOKEN }, REQUIRED],
    ['a non-string password', { token: TOKEN, password: 12345678 }, REQUIRED],
    [
      'a password one character too short',
      { token: TOKEN, password: 'a'.repeat(MIN_PASSWORD_LENGTH - 1) },
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
    ],
    [
      'a password too long in bytes but not in characters',
      { token: TOKEN, password: multiByte },
      `Password must be ${MAX_PASSWORD_BYTES} bytes or fewer`,
    ],
  ])('answers 400 to %s and keeps the link usable', async (_name, body, error) => {
    const record = seedLink();

    const res = await call(resetPassword, { body });

    expect(res.code).toBe(400);
    expect(res.body).toEqual({ error });
    expectPasswordUnchanged();
    expect(db.resets).toEqual([record]);
    expect((await reset(TOKEN)).code).toBe(200);
  });

  it('answers OPTIONS with 204 and Allow: POST', async () => {
    const res = await call(resetPassword, { method: 'OPTIONS' });

    expect(res.code).toBe(204);
    expect(res.headers.Allow).toBe('POST');
    expect(res.end).toHaveBeenCalledTimes(1);
  });

  it('answers GET with 405 and Allow: POST', async () => {
    const res = await call(resetPassword, { method: 'GET' });

    expect(res.code).toBe(405);
    expect(res.headers.Allow).toBe('POST');
    expect(res.body).toEqual({ error: 'Method not allowed' });
  });
});

describe('reset-password when the database fails', () => {
  const failure = new Error('connection lost');

  function expectServerError(res) {
    expect(res.code).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
    expect(consoleError).toHaveBeenCalledWith('Reset password error:', failure);
    expectPasswordUnchanged();
  }

  it('answers 500 and keeps the link when the lookup fails', async () => {
    const record = seedLink();
    vi.spyOn(resets, 'findOne').mockRejectedValueOnce(failure);

    expectServerError(await reset(TOKEN));

    expect(db.resets).toEqual([record]);
  });

  it('answers 500 with the link already consumed when saving the password fails', async () => {
    seedLink();
    vi.spyOn(users, 'findOneAndUpdate').mockRejectedValueOnce(failure);

    expectServerError(await reset(TOKEN));

    // Safer than a link that could be used twice: the user asks for a new one.
    expect(db.resets).toEqual([]);
  });
});
