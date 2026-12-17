import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ObjectId } from 'mongodb';

// The per-address cooldown. Vercel builds no function from a path under api/
// that starts with an underscore, so __tests__ is not deployed. The limiters
// are the real ones; the database and the mailer are stubs.
const db = vi.hoisted(() => ({
  findOne: vi.fn(),
  deleteMany: vi.fn(),
  insertOne: vi.fn(),
  sendMail: vi.fn(),
  getRateLimitsCollection: vi.fn(),
}));

vi.mock('../../../lib/mongodb.js', () => ({
  getUsersCollection: async () => ({ findOne: db.findOne }),
  getPasswordResetsCollection: async () => ({ deleteMany: db.deleteMany, insertOne: db.insertOne }),
  getRateLimitsCollection: db.getRateLimitsCollection,
}));
vi.mock('../../../lib/mailer.js', () => ({ sendMail: db.sendMail }));

const GENERIC = { message: 'If that email address has an account, a reset link is on its way.' };
const user = { _id: new ObjectId(), email: 'cook@example.com', name: 'Cook' };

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

beforeEach(async () => {
  // lib/auth.js throws at import without JWT_SECRET.
  vi.stubEnv('JWT_SECRET', 'test-secret');
  vi.stubEnv('VERCEL_ENV', '');
  vi.stubEnv('APP_ORIGIN', 'https://app.example');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.resetModules();

  rateLimits = fakeRateLimits();
  db.getRateLimitsCollection.mockReset().mockResolvedValue(rateLimits);
  db.findOne.mockReset().mockResolvedValue(user);
  db.deleteMany.mockReset().mockResolvedValue({ deletedCount: 0 });
  db.insertOne.mockReset().mockResolvedValue({ acknowledged: true });
  db.sendMail.mockReset().mockResolvedValue({ sent: true });
  handler = (await import('../forgot-password.js')).default;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function post(email, ip = '203.0.113.1') {
  const res = {
    status: vi.fn(function status() { return this; }),
    json: vi.fn(function json() { return this; }),
    setHeader: vi.fn(),
    end: vi.fn(),
  };
  await handler({ method: 'POST', body: { email }, headers: { 'x-forwarded-for': ip } }, res);
  // The reset token and mail are finished after the response.
  await new Promise((resolve) => setImmediate(resolve));
  expect(res.status).toHaveBeenCalledWith(200);
  expect(res.json).toHaveBeenCalledWith(GENERIC);
}

describe('forgot-password cooldown per email address', () => {
  it('sends one email, nothing for a repeat from another IP within 60 s, and another after 61 s', async () => {
    await post('cook@example.com', '203.0.113.1');
    expect(db.sendMail).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(59000);
    await post('cook@example.com', '203.0.113.2');

    expect(db.findOne).toHaveBeenCalledTimes(1);
    expect(db.deleteMany).toHaveBeenCalledTimes(1);
    expect(db.insertOne).toHaveBeenCalledTimes(1);
    expect(db.sendMail).toHaveBeenCalledTimes(1);
    expect([...rateLimits.docs.keys()]).toEqual([
      'forgot:203.0.113.1', 'reset-email:cook@example.com', 'forgot:203.0.113.2',
    ]);

    // 61 s after the first request.
    vi.advanceTimersByTime(2000);
    await post('cook@example.com', '203.0.113.3');
    expect(db.sendMail).toHaveBeenCalledTimes(2);
  });

  it('counts different case and surrounding spaces as the same address', async () => {
    await post('cook@example.com');
    await post('Cook@Example.com ');

    expect(db.sendMail).toHaveBeenCalledTimes(1);
  });

  it('sends again after 60 s', async () => {
    await post('cook@example.com');
    vi.advanceTimersByTime(61000);
    await post('cook@example.com');

    expect(db.sendMail).toHaveBeenCalledTimes(2);
  });

  it('keeps addresses apart', async () => {
    await post('cook@example.com');
    await post('baker@example.com');

    expect(db.sendMail).toHaveBeenCalledTimes(2);
  });

  it('starts the cooldown for an unknown address too', async () => {
    db.findOne.mockResolvedValue(null);

    await post('nobody@example.com', '203.0.113.1');
    await post('nobody@example.com', '203.0.113.2');

    expect(db.findOne).toHaveBeenCalledTimes(1);
    expect(db.deleteMany).not.toHaveBeenCalled();
    expect(db.sendMail).not.toHaveBeenCalled();
  });

  it.each([
    ['getting the collection', () => db.getRateLimitsCollection.mockRejectedValue(new Error('connection lost'))],
    ['counting the request', () => {
      rateLimits.findOneAndUpdate = async () => { throw new Error('connection lost'); };
    }],
  ])('answers generically and sends nothing when %s fails', async (_name, breakStore) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    breakStore();

    await post('cook@example.com');

    expect(consoleError).toHaveBeenCalled();
    expect(db.findOne).not.toHaveBeenCalled();
    expect(db.deleteMany).not.toHaveBeenCalled();
    expect(db.sendMail).not.toHaveBeenCalled();
  });
});
