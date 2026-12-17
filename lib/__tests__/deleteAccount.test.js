import { describe, it, expect, beforeEach, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';

// Vercel deploys no function from a path starting with "_", so this file is
// not served as an API route.

// An in-memory stand-in for the four collections, recording every delete
// call so the filters and their order can be checked.
const db = vi.hoisted(() => ({
  users: [],
  meals: [],
  ingredients: [],
  resets: [],
  calls: [],
  failOn: null,
}));

vi.mock('../mongodb.js', () => {
  const sameId = (filter) => (doc) => doc._id.toString() === filter._id.toString();

  const byUserId = (name) => ({
    async deleteMany(filter) {
      db.calls.push({ collection: name, op: 'deleteMany', filter });
      if (db.failOn === name) throw new Error(`${name} unavailable`);
      const list = db[name];
      const kept = list.filter((doc) => doc.userId !== filter.userId);
      const deletedCount = list.length - kept.length;
      list.splice(0, list.length, ...kept);
      return { deletedCount };
    },
  });

  const users = {
    async findOne(filter) {
      return db.users.find(sameId(filter)) ?? null;
    },
    async deleteOne(filter) {
      db.calls.push({ collection: 'users', op: 'deleteOne', filter });
      const index = db.users.findIndex(sameId(filter));
      if (index !== -1) db.users.splice(index, 1);
      return { deletedCount: index === -1 ? 0 : 1 };
    },
  };

  return {
    getUsersCollection: async () => users,
    getMealsCollection: async () => byUserId('meals'),
    getIngredientsCollection: async () => byUserId('ingredients'),
    getPasswordResetsCollection: async () => byUserId('resets'),
  };
});

// lib/auth.js throws at import without JWT_SECRET.
process.env.JWT_SECRET = 'test-secret';
const { default: handler } = await import('../../api/user/index.js');

const PASSWORD = 'correct-horse-1';
const HASH = bcrypt.hashSync(PASSWORD, 4);

let me;
let other;
let token;

function seedUser(id) {
  const userId = id.toString();
  db.users.push({ _id: id, name: 'Cook', email: `${userId}@example.com`, password: HASH });
  db.meals.push({ _id: new ObjectId(), userId, name: 'Oats' });
  db.ingredients.push({ _id: new ObjectId(), userId, name: 'Rice' });
  db.resets.push({ _id: new ObjectId(), userId, tokenHash: `hash-${userId}` });
}

beforeEach(() => {
  for (const key of ['users', 'meals', 'ingredients', 'resets', 'calls']) {
    db[key].splice(0, db[key].length);
  }
  db.failOn = null;
  me = new ObjectId();
  other = new ObjectId();
  seedUser(me);
  seedUser(other);
  token = jwt.sign({ userId: me.toString() }, 'test-secret', { expiresIn: '30d' });
});

async function call({ method = 'DELETE', auth = token, body } = {}) {
  const res = {
    code: undefined,
    body: undefined,
    headers: {},
    status(code) { this.code = code; return this; },
    json(data) { this.body = data; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    end() { return this; },
  };
  const headers = auth ? { authorization: `Bearer ${auth}` } : {};
  await handler({ method, headers, body }, res);
  return res;
}

function otherUserIntact() {
  const id = other.toString();
  expect(db.users.some((u) => u._id.equals(other))).toBe(true);
  expect(db.meals.filter((d) => d.userId === id)).toHaveLength(1);
  expect(db.ingredients.filter((d) => d.userId === id)).toHaveLength(1);
  expect(db.resets.filter((d) => d.userId === id)).toHaveLength(1);
}

describe('DELETE /api/user', () => {
  it('answers OPTIONS with 204 and Allow: DELETE', async () => {
    const res = await call({ method: 'OPTIONS' });
    expect(res.code).toBe(204);
    expect(res.headers.Allow).toBe('DELETE');
  });

  it.each(['GET', 'POST', 'PUT'])('answers %s with 405 and Allow: DELETE', async (method) => {
    const res = await call({ method, body: { password: PASSWORD } });
    expect(res.code).toBe(405);
    expect(res.headers.Allow).toBe('DELETE');
    expect(db.calls).toEqual([]);
  });

  it('answers 401 without a token or with a bad one', async () => {
    expect((await call({ auth: null, body: { password: PASSWORD } })).code).toBe(401);
    const bad = await call({ auth: 'not-a-jwt', body: { password: PASSWORD } });
    expect(bad.code).toBe(401);
    expect(bad.body).toEqual({ error: 'Unauthorized' });
    expect(db.calls).toEqual([]);
  });

  it.each([undefined, {}, { password: '' }, { password: 123 }, 'raw'])(
    'answers 400 when the password is missing or not text (%j)',
    async (body) => {
      const res = await call({ body });
      expect(res.code).toBe(400);
      expect(res.body).toEqual({ error: 'Password is required' });
      expect(db.calls).toEqual([]);
    }
  );

  it('answers 400 Password is incorrect, not 401, and deletes nothing', async () => {
    const res = await call({ body: { password: 'wrong-password' } });
    expect(res.code).toBe(400);
    expect(res.body).toEqual({ error: 'Password is incorrect' });
    expect(db.calls).toEqual([]);
    expect(db.meals).toHaveLength(2);
  });

  it('answers 429 with Retry-After after 10 attempts for one user', async () => {
    for (let i = 0; i < 10; i += 1) {
      expect((await call({ body: { password: 'wrong' } })).code).toBe(400);
    }
    const limited = await call({ body: { password: PASSWORD } });
    expect(limited.code).toBe(429);
    expect(Number(limited.headers['Retry-After'])).toBeGreaterThan(0);
    expect(db.calls).toEqual([]);

    // The other user's counter is separate.
    const otherToken = jwt.sign({ userId: other.toString() }, 'test-secret');
    expect((await call({ auth: otherToken, body: { password: 'wrong' } })).code).toBe(400);
  });

  it('deletes meals, pantry, reset tokens, then the user, filtered on the caller only', async () => {
    const res = await call({ body: { password: PASSWORD } });

    expect(res.code).toBe(200);
    expect(res.body).toEqual({ deleted: { meals: 1, ingredients: 1 } });

    const id = me.toString();
    expect(db.calls.map((c) => [c.collection, c.op])).toEqual([
      ['meals', 'deleteMany'],
      ['ingredients', 'deleteMany'],
      ['resets', 'deleteMany'],
      ['users', 'deleteOne'],
    ]);
    for (const c of db.calls.slice(0, 3)) {
      expect(c.filter).toEqual({ userId: id });
    }
    expect(Object.keys(db.calls[3].filter)).toEqual(['_id']);
    expect(db.calls[3].filter._id.toString()).toBe(id);

    expect(db.users.some((u) => u._id.equals(me))).toBe(false);
    expect(db.meals.some((d) => d.userId === id)).toBe(false);
    expect(db.ingredients.some((d) => d.userId === id)).toBe(false);
    expect(db.resets.some((d) => d.userId === id)).toBe(false);
    otherUserIntact();
  });

  it('ignores any userId sent in the body', async () => {
    const res = await call({ body: { password: PASSWORD, userId: other.toString() } });
    expect(res.code).toBe(200);
    otherUserIntact();
  });

  it('reports zero counts for an account with no meals or pantry items', async () => {
    const id = me.toString();
    db.meals.splice(0, db.meals.length, ...db.meals.filter((d) => d.userId !== id));
    db.ingredients.splice(0, db.ingredients.length, ...db.ingredients.filter((d) => d.userId !== id));

    const res = await call({ body: { password: PASSWORD } });
    expect(res.code).toBe(200);
    expect(res.body).toEqual({ deleted: { meals: 0, ingredients: 0 } });
    otherUserIntact();
  });

  it('answers 401 to the token once the account is gone', async () => {
    expect((await call({ body: { password: PASSWORD } })).code).toBe(200);
    expect((await call({ body: { password: PASSWORD } })).code).toBe(401);
  });

  it('keeps the user record when a step fails part way, so the user can retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.failOn = 'ingredients';
    const res = await call({ body: { password: PASSWORD } });
    expect(res.code).toBe(500);
    expect(db.users.some((u) => u._id.equals(me))).toBe(true);
    expect(db.calls.some((c) => c.collection === 'users')).toBe(false);

    db.failOn = null;
    const retry = await call({ body: { password: PASSWORD } });
    expect(retry.code).toBe(200);
    expect(retry.body).toEqual({ deleted: { meals: 0, ingredients: 1 } });
    otherUserIntact();
  });
});
