import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ObjectId } from 'mongodb';
import bcrypt from 'bcryptjs';

// The per-IP limits of login and forgot-password. The limiter is the real one;
// the database and the mailer are stubs. The per-address reset cooldown is
// covered in api/auth/__tests__/forgot-password.test.js, so it never limits here.
const db = vi.hoisted(() => ({
  findOne: vi.fn(),
  deleteMany: vi.fn(),
  insertOne: vi.fn(),
  sendMail: vi.fn(),
}));

vi.mock('../mongodb.js', () => ({
  getUsersCollection: async () => ({ findOne: db.findOne }),
  getPasswordResetsCollection: async () => ({ deleteMany: db.deleteMany, insertOne: db.insertOne }),
  // No live window is ever found, so every request starts a new one.
  getRateLimitsCollection: async () => ({
    findOneAndUpdate: async () => null,
    updateOne: async () => ({}),
  }),
}));
vi.mock('../mailer.js', () => ({ sendMail: db.sendMail }));

const EMAIL = 'cook@example.com';
const IP = '203.0.113.5';
const OTHER_IP = '198.51.100.7';
const GENERIC = { message: 'If that email address has an account, a reset link is on its way.' };
const INVALID = { error: 'Invalid email or password' };
const LIMITED = { error: 'Too many login attempts. Please try again later.' };
const user = {
  _id: new ObjectId(),
  name: 'Test',
  email: EMAIL,
  password: bcrypt.hashSync('right-password', 4),
};

let login;
let forgotPassword;

beforeEach(async () => {
  // lib/auth.js throws at import without JWT_SECRET.
  vi.stubEnv('JWT_SECRET', 'test-secret');
  vi.stubEnv('VERCEL_ENV', '');
  vi.stubEnv('APP_ORIGIN', '');
  // Only Date is faked, so the window and Retry-After are exact.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  // Fresh modules, so the limiter's Map starts empty.
  vi.resetModules();

  db.findOne.mockReset().mockImplementation(async ({ email }) => (email === EMAIL ? user : null));
  db.deleteMany.mockReset().mockResolvedValue({ deletedCount: 0 });
  db.insertOne.mockReset().mockResolvedValue({ acknowledged: true });
  db.sendMail.mockReset().mockResolvedValue({ sent: true });
  login = (await import('../../api/auth/login.js')).default;
  forgotPassword = (await import('../../api/auth/forgot-password.js')).default;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function post(handler, body, ip = IP) {
  const res = {
    code: undefined,
    body: undefined,
    headers: {},
    status(code) { this.code = code; return this; },
    json(data) { this.body = data; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    end() {},
  };
  await handler({ method: 'POST', headers: { 'x-forwarded-for': ip, host: 'localhost' }, body }, res);
  // The reset token and mail are finished after the response.
  await new Promise((resolve) => setImmediate(resolve));
  return res;
}

const wrongLogin = (ip) => post(login, { email: EMAIL, password: 'wrong-password' }, ip);
const rightLogin = () => post(login, { email: EMAIL, password: 'right-password' });

async function expectInvalidLogins(times) {
  for (let i = 0; i < times; i += 1) {
    const res = await wrongLogin();
    expect(res.code).toBe(401);
    expect(res.body).toEqual(INVALID);
  }
}

describe('login limit per client IP', () => {
  it('answers the 11th attempt with 429 and Retry-After, even with the right password', async () => {
    await expectInvalidLogins(10);

    const eleventh = await wrongLogin();
    expect(eleventh.code).toBe(429);
    expect(eleventh.body).toEqual(LIMITED);
    expect(eleventh.headers['Retry-After']).toBe('900');

    const right = await rightLogin();
    expect(right.code).toBe(429);
    expect(right.body).toEqual(LIMITED);
    // A limited attempt never reaches the database.
    expect(db.findOne).toHaveBeenCalledTimes(10);
  });

  it('does not limit another IP', async () => {
    await expectInvalidLogins(10);
    expect((await wrongLogin()).code).toBe(429);

    expect((await wrongLogin(OTHER_IP)).code).toBe(401);
  });

  it('clears the counter after a successful login', async () => {
    await expectInvalidLogins(9);

    const success = await rightLogin();
    expect(success.code).toBe(200);
    expect(success.body.token).toEqual(expect.any(String));

    await expectInvalidLogins(10);
  });
});

describe('login validation runs before counting', () => {
  it.each([
    ['a missing password', { email: EMAIL }, 'Email and password are required'],
    ['a numeric password', { email: EMAIL, password: 12345 }, 'Email and password must be text'],
  ])('does not count 15 attempts with %s', async (_name, body, error) => {
    for (let i = 0; i < 15; i += 1) {
      const res = await post(login, body);
      expect(res.code).toBe(400);
      expect(res.body).toEqual({ error });
    }

    // All 10 attempts are still there.
    await expectInvalidLogins(10);
  });
});

describe('forgot-password limit per client IP', () => {
  it('answers the 11th request generically and sends no mail', async () => {
    for (let i = 0; i < 11; i += 1) {
      const res = await post(forgotPassword, { email: EMAIL });
      expect(res.code).toBe(200);
      expect(res.body).toEqual(GENERIC);
    }

    expect(db.sendMail).toHaveBeenCalledTimes(10);
    expect(db.insertOne).toHaveBeenCalledTimes(10);
  });

  it('keeps a separate counter from login', async () => {
    for (let i = 0; i < 11; i += 1) await post(forgotPassword, { email: EMAIL });

    await expectInvalidLogins(1);
  });
});
