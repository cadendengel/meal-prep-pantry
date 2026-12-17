import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ObjectId } from 'mongodb';
import bcrypt from 'bcryptjs';

// The per-IP limits of login and forgot-password. The limiter is the real one;
// the database and the mailer are stubs. The per-address reset cooldown is
// covered in api/auth/__tests__/forgot-password.test.js: the forgot-password
// tests here use a new address for every request, so it never limits them.
const db = vi.hoisted(() => ({
  findOne: vi.fn(),
  deleteMany: vi.fn(),
  insertOne: vi.fn(),
  sendMail: vi.fn(),
  getRateLimitsCollection: vi.fn(),
}));

vi.mock('../mongodb.js', () => ({
  getUsersCollection: async () => ({ findOne: db.findOne }),
  getPasswordResetsCollection: async () => ({ deleteMany: db.deleteMany, insertOne: db.insertOne }),
  getRateLimitsCollection: db.getRateLimitsCollection,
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

// Just the three calls the limiter makes.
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
    async deleteOne({ _id }) {
      return { deletedCount: docs.delete(_id) ? 1 : 0 };
    },
  };
}

let rateLimits;
let login;
let forgotPassword;

// A separately loaded copy of a handler, as another serverless instance has.
async function loadCopy(name) {
  vi.resetModules();
  return (await import(`../../api/auth/${name}.js`)).default;
}

beforeEach(async () => {
  // lib/auth.js throws at import without JWT_SECRET.
  vi.stubEnv('JWT_SECRET', 'test-secret');
  vi.stubEnv('VERCEL_ENV', '');
  vi.stubEnv('APP_ORIGIN', '');
  // Only Date is faked, so the window and Retry-After are exact.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

  rateLimits = fakeRateLimits();
  db.getRateLimitsCollection.mockReset().mockResolvedValue(rateLimits);
  db.findOne.mockReset().mockImplementation(async ({ email }) => (email === EMAIL ? user : null));
  db.deleteMany.mockReset().mockResolvedValue({ deletedCount: 0 });
  db.insertOne.mockReset().mockResolvedValue({ acknowledged: true });
  db.sendMail.mockReset().mockResolvedValue({ sent: true });
  login = await loadCopy('login');
  forgotPassword = await loadCopy('forgot-password');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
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
    // A limited attempt never looks up the user.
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
    expect(rateLimits.docs.has(`login:${IP}`)).toBe(false);

    await expectInvalidLogins(10);
    expect((await wrongLogin()).code).toBe(429);
  });

  it('clears only its own counter', async () => {
    await wrongLogin(OTHER_IP);
    await post(forgotPassword, { email: EMAIL });
    await wrongLogin();

    expect((await rightLogin()).code).toBe(200);

    expect([...rateLimits.docs.keys()]).toEqual([
      `login:${OTHER_IP}`, `forgot:${IP}`, `reset-email:${EMAIL}`,
    ]);
    expect(rateLimits.docs.get(`login:${OTHER_IP}`).count).toBe(1);
    expect(rateLimits.docs.get(`forgot:${IP}`).count).toBe(1);
  });

  it('starts a new window after 15 minutes', async () => {
    await expectInvalidLogins(10);

    vi.advanceTimersByTime(60 * 1000);
    expect((await wrongLogin()).headers['Retry-After']).toBe('840');

    vi.advanceTimersByTime(14 * 60 * 1000);
    await expectInvalidLogins(10);
  });

  it('shares the counter between serverless instances', async () => {
    const otherLogin = await loadCopy('login');
    expect(otherLogin).not.toBe(login);
    const wrong = { email: EMAIL, password: 'wrong-password' };
    const right = { email: EMAIL, password: 'right-password' };

    for (let i = 0; i < 5; i += 1) {
      expect((await post(login, wrong)).code).toBe(401);
      expect((await post(otherLogin, wrong)).code).toBe(401);
    }

    for (const handler of [login, otherLogin]) {
      for (const body of [wrong, right]) {
        const res = await post(handler, body);
        expect(res.code).toBe(429);
        expect(res.body).toEqual(LIMITED);
        expect(res.headers['Retry-After']).toBe('900');
      }
      expect((await post(handler, wrong, OTHER_IP)).code).toBe(401);
    }
    // The 10 counted attempts and the 2 from the other IP.
    expect(db.findOne).toHaveBeenCalledTimes(12);
  });
});

describe('login when the rate limit store fails', () => {
  const failure = new Error('connection lost');
  const failing = async () => { throw failure; };

  it.each([
    ['getting the collection', () => db.getRateLimitsCollection.mockRejectedValue(failure), 'Login rate limit failed:'],
    ['counting the attempt', () => { rateLimits.findOneAndUpdate = failing; }, 'Login rate limit failed:'],
    ['clearing the counter', () => { rateLimits.deleteOne = failing; }, 'Login rate limit reset failed:'],
  ])('still checks the password when %s fails', async (_name, breakStore, message) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    breakStore();

    await expectInvalidLogins(1);
    const success = await rightLogin();

    expect(success.code).toBe(200);
    expect(success.body.token).toEqual(expect.any(String));
    expect(consoleError).toHaveBeenCalledWith(message, failure);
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
    expect((await wrongLogin()).code).toBe(429);
  });
});

describe('forgot-password limit per client IP', () => {
  const address = (n) => `cook${n}@example.com`;

  beforeEach(() => {
    // Every address is registered.
    db.findOne.mockImplementation(async ({ email }) => ({ ...user, email }));
  });

  it('shares the counter between serverless instances and sends no mail for the 11th request', async () => {
    const otherForgotPassword = await loadCopy('forgot-password');
    expect(otherForgotPassword).not.toBe(forgotPassword);

    for (let i = 1; i <= 11; i += 1) {
      const res = await post(i % 2 ? forgotPassword : otherForgotPassword, { email: address(i) });
      // The same for the 11th: nothing shows that the limit was hit.
      expect(res.code).toBe(200);
      expect(res.body).toEqual(GENERIC);
      expect(res.headers).toEqual({});
    }

    expect(db.sendMail.mock.calls.map(([mail]) => mail.to)).toEqual(
      Array.from({ length: 10 }, (_, i) => address(i + 1))
    );
    expect(db.insertOne).toHaveBeenCalledTimes(10);
    expect(rateLimits.docs.has(`reset-email:${address(10)}`)).toBe(true);
    expect(rateLimits.docs.has(`reset-email:${address(11)}`)).toBe(false);

    // Another IP is not limited.
    await post(forgotPassword, { email: address(11) }, OTHER_IP);
    expect(db.sendMail).toHaveBeenCalledTimes(11);
  });

  it('keeps a separate counter from login', async () => {
    for (let i = 1; i <= 11; i += 1) await post(forgotPassword, { email: address(i) });

    await expectInvalidLogins(1);
    expect((await rightLogin()).code).toBe(200);
    expect(rateLimits.docs.get(`forgot:${IP}`).count).toBe(11);
  });
});
