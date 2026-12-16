import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ObjectId } from 'mongodb';

// The handler lives in api/auth/, but its test lives here: every file under
// api/ is deployed by Vercel as a serverless function. The database, mailer
// and rate limiter are stubs, so no MONGODB_URI or Gmail account is needed.
const {
  findOne, deleteMany, insertOne, getUsersCollection, getPasswordResetsCollection,
  sendMail, consumeAttempt, getClientKey, getRateLimitsCollection, consumeWindow,
} = vi.hoisted(() => {
  const findOne = vi.fn();
  const deleteMany = vi.fn();
  const insertOne = vi.fn();
  return {
    findOne,
    deleteMany,
    insertOne,
    getUsersCollection: vi.fn(async () => ({ findOne })),
    getPasswordResetsCollection: vi.fn(async () => ({ deleteMany, insertOne })),
    sendMail: vi.fn(),
    consumeAttempt: vi.fn(),
    getClientKey: vi.fn(),
    getRateLimitsCollection: vi.fn(async () => ({})),
    consumeWindow: vi.fn(),
  };
});

vi.mock('../mongodb.js', () => ({
  getUsersCollection, getPasswordResetsCollection, getRateLimitsCollection,
}));
vi.mock('../mailer.js', () => ({ sendMail }));
vi.mock('../rateLimit.js', () => ({ consumeAttempt, getClientKey }));
vi.mock('../rateLimitStore.js', () => ({ consumeWindow }));

const ENV_KEYS = ['VERCEL_ENV', 'APP_ORIGIN', 'JWT_SECRET'];
const GENERIC = { message: 'If that email address has an account, a reset link is on its way.' };
const user = { _id: new ObjectId(), email: 'ada@example.com', name: 'Ada' };
let saved;
let consoleError;

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  // lib/auth.js (sendError/sendSuccess) throws at import without JWT_SECRET.
  process.env.JWT_SECRET = 'test-secret';
  vi.resetModules();

  findOne.mockReset().mockResolvedValue(user);
  deleteMany.mockReset().mockResolvedValue({ deletedCount: 0 });
  insertOne.mockReset().mockResolvedValue({ acknowledged: true });
  getUsersCollection.mockClear();
  getPasswordResetsCollection.mockClear();
  sendMail.mockReset().mockResolvedValue({ sent: true });
  consumeAttempt.mockReset().mockReturnValue({ limited: false });
  getClientKey.mockReset().mockReturnValue('test-client');
  consumeWindow.mockReset().mockResolvedValue({ limited: false });
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  vi.restoreAllMocks();
});

const load = async () => (await import('../../api/auth/forgot-password.js')).default;

function mockRes() {
  return {
    status: vi.fn(function status() { return this; }),
    json: vi.fn(function json() { return this; }),
    setHeader: vi.fn(),
    end: vi.fn(),
  };
}

async function post(email, host = 'localhost:3210') {
  const handler = await load();
  const res = mockRes();
  await handler({ method: 'POST', body: { email }, headers: { host } }, res);
  return res;
}

function expectGeneric(res) {
  expect(res.status).toHaveBeenCalledWith(200);
  expect(res.json).toHaveBeenCalledWith(GENERIC);
}

describe('forgot-password in production without APP_ORIGIN (AC-3)', () => {
  for (const [label, value] of [['unset', undefined], ['blank', '  ']]) {
    it(`mints no token and answers generically when APP_ORIGIN is ${label}`, async () => {
      process.env.VERCEL_ENV = 'production';
      if (value !== undefined) process.env.APP_ORIGIN = value;

      const res = await post('ada@example.com');

      expectGeneric(res);
      expect(consoleError).toHaveBeenCalled();
      expect(consoleError.mock.calls.flat().join(' ')).toContain('APP_ORIGIN');
      expect(findOne).not.toHaveBeenCalled();
      expect(deleteMany).not.toHaveBeenCalled();
      expect(insertOne).not.toHaveBeenCalled();
      expect(sendMail).not.toHaveBeenCalled();
    });
  }

  it('still answers 400 when the email is missing', async () => {
    process.env.VERCEL_ENV = 'production';
    const handler = await load();
    const res = mockRes();
    await handler({ method: 'POST', body: {}, headers: { host: 'x' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });
});

describe('forgot-password in production with APP_ORIGIN (AC-4)', () => {
  it('builds the link from APP_ORIGIN, never the Host header', async () => {
    process.env.VERCEL_ENV = 'production';
    process.env.APP_ORIGIN = 'https://app.example';

    const res = await post('ada@example.com', 'evil.example');

    expectGeneric(res);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const { text, to } = sendMail.mock.calls[0][0];
    expect(to).toBe('ada@example.com');
    expect(text).toContain('https://app.example/reset-password?token=');
    expect(text).not.toContain('evil.example');
    expect(insertOne).toHaveBeenCalledTimes(1);
  });

  it('trims surrounding whitespace from APP_ORIGIN', async () => {
    process.env.VERCEL_ENV = 'production';
    process.env.APP_ORIGIN = '  https://app.example  ';

    await post('ada@example.com', 'evil.example');

    expect(sendMail.mock.calls[0][0].text).toContain('\nhttps://app.example/reset-password?token=');
  });
});

describe('forgot-password outside production (AC-5)', () => {
  it('falls back to the Host header when APP_ORIGIN is unset', async () => {
    const res = await post('ada@example.com', 'localhost:3210');

    expectGeneric(res);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0].text).toContain('https://localhost:3210/reset-password?token=');
  });

  it('sends nothing for an unknown address and answers the same', async () => {
    findOne.mockResolvedValue(null);

    const res = await post('nobody@example.com', 'localhost:3210');

    expectGeneric(res);
    expect(sendMail).not.toHaveBeenCalled();
    expect(insertOne).not.toHaveBeenCalled();
  });

  it('keeps the Host fallback on a preview deploy', async () => {
    process.env.VERCEL_ENV = 'preview';

    await post('ada@example.com', 'pr-1.vercel.app');

    expect(sendMail.mock.calls[0][0].text).toContain('https://pr-1.vercel.app/reset-password?token=');
  });
});
