import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ObjectId } from 'mongodb';
import { fakeReq, fakeRes, fakeRecords } from './handlerFakes.js';

// The database, mailer and rate limiter are stubs, so no MONGODB_URI or Gmail
// account is needed.
const {
  findOne, deleteMany, insertOne, getUsersCollection, getPasswordResetsCollection,
  sendMail, getClientKey, getRateLimitsCollection, consumeWindow, waitUntil,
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
    getClientKey: vi.fn(),
    getRateLimitsCollection: vi.fn(async () => ({})),
    consumeWindow: vi.fn(),
    waitUntil: vi.fn(),
  };
});

vi.mock('../mongodb.js', () => ({
  getUsersCollection, getPasswordResetsCollection, getRateLimitsCollection,
}));
vi.mock('@vercel/functions', () => ({ waitUntil }));
vi.mock('../mailer.js', () => ({ sendMail }));
vi.mock('../rateLimit.js', () => ({ getClientKey }));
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
  getClientKey.mockReset().mockReturnValue('test-client');
  consumeWindow.mockReset().mockResolvedValue({ limited: false });
  waitUntil.mockReset();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const load = async () => (await import('../../api/auth/forgot-password.js')).default;

// What the handler left running after its response.
const background = () => Promise.all(waitUntil.mock.calls.map(([promise]) => promise));

// Answers without waiting for the background work.
async function respond(email, host = 'localhost:3210') {
  const handler = await load();
  const res = fakeRes();
  await handler(fakeReq({ body: { email }, host }), res);
  return res;
}

async function post(email, host) {
  const res = await respond(email, host);
  await background();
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
    const res = fakeRes();
    await handler(fakeReq({ body: {}, host: 'x' }), res);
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

describe('forgot-password reset link and mail', () => {
  it('removes only the asking user’s older link', async () => {
    const otherUserId = new ObjectId().toString();
    const docs = [
      { userId: user._id.toString(), tokenHash: 'own-old' },
      { userId: otherUserId, tokenHash: 'other-pending' },
    ];
    const resets = fakeRecords(docs);
    getPasswordResetsCollection.mockResolvedValueOnce({
      deleteMany: resets.deleteMany,
      insertOne: async (doc) => { docs.push(doc); },
    });

    await post('ada@example.com');

    expect(docs.map((doc) => [doc.userId, doc.tokenHash])).toEqual([
      [otherUserId, 'other-pending'],
      [user._id.toString(), expect.not.stringMatching('own-old')],
    ]);
  });

  it('stores a link that expires 30 minutes from now', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

    await post('ada@example.com');

    expect(insertOne.mock.calls[0][0].expiresAt).toEqual(new Date('2026-01-01T00:30:00Z'));
  });

  it('has the reset subject and greets the user by name', async () => {
    findOne.mockResolvedValue({ ...user, name: 'Grace Hopper' });

    await post('ada@example.com');

    const { subject, text } = sendMail.mock.calls[0][0];
    expect(subject).toBe('Reset your Meal Prep Pantry password');
    expect(text).toMatch(/^Hello Grace Hopper,\n\n/);
  });
});

describe('forgot-password response time', () => {
  it('answers a registered address while the mail is still being sent', async () => {
    let finishSending;
    sendMail.mockReturnValue(new Promise((resolve) => { finishSending = resolve; }));

    // Would time out if the handler waited for sendMail.
    const res = await respond('ada@example.com');

    expectGeneric(res);
    expect(waitUntil).toHaveBeenCalledTimes(1);

    finishSending({ sent: true });
    await background();
    expect(deleteMany).toHaveBeenCalledTimes(1);
    expect(insertOne).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['deleting old tokens', deleteMany],
    ['storing the token', insertOne],
    ['looking up the token collection', getPasswordResetsCollection],
    ['sending the mail', sendMail],
  ])('answers generically and logs when %s fails', async (_name, step) => {
    const failure = new Error('connection lost');
    step.mockRejectedValueOnce(failure);

    const res = await respond('ada@example.com');

    expectGeneric(res);
    // Resolves: the failure is handled, never an unhandled rejection.
    await background();
    expect(consoleError).toHaveBeenCalledWith('Forgot password error:', failure);
  });
});

describe('forgot-password requests that send nothing', () => {
  it.each([
    ['OPTIONS', 204, undefined],
    ['GET', 405, { error: 'Method not allowed' }],
  ])('answers %s with %i and Allow: POST', async (method, code, body) => {
    const handler = await load();
    const res = fakeRes();
    await handler(fakeReq({ method }), res);

    expect(res.code).toBe(code);
    expect(res.headers.Allow).toBe('POST');
    expect(res.body).toEqual(body);
    expect(findOne).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('answers 400 without a body', async () => {
    const handler = await load();
    const res = fakeRes();
    await handler(fakeReq(), res);

    expect(res.code).toBe(400);
    expect(res.body).toEqual({ error: 'Email is required' });
  });

  it('answers generically and logs when the user lookup fails', async () => {
    const failure = new Error('connection lost');
    getUsersCollection.mockRejectedValueOnce(failure);

    const res = await post('ada@example.com');

    expectGeneric(res);
    expect(consoleError).toHaveBeenCalledWith('Forgot password error:', failure);
    expect(sendMail).not.toHaveBeenCalled();
  });
});
