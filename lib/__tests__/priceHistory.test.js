import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { fakeReq, fakeRes, fakeCollection } from './handlerFakes.js';
import { appendPrice } from '../priceHistory.js';

const db = vi.hoisted(() => ({ users: [], ingredients: null }));

vi.mock('../mongodb.js', () => ({
  getUsersCollection: async () => ({
    async findOne(filter) {
      return db.users.find((user) => user._id.toString() === filter._id.toString()) ?? null;
    },
  }),
  getMealsCollection: async () => null,
  getIngredientsCollection: async () => db.ingredients,
}));

process.env.JWT_SECRET = 'test-secret';
const { default: itemsHandler } = await import('../../api/ingredients/index.js');
const { default: itemHandler } = await import('../../api/ingredient.js');

const TODAY = '2026-12-22';
const kroger = { store: 'Kroger', price: 3.49, date: TODAY };

describe('appendPrice', () => {
  it('starts a history when the stored one is missing, null or not an array', () => {
    for (const bad of [undefined, null, 'x', {}, 5]) {
      expect(appendPrice(bad, kroger)).toEqual([kroger]);
    }
  });

  it('does not repeat the same price at the same store on the same day', () => {
    expect(appendPrice([kroger], kroger)).toEqual([kroger]);
  });

  it('adds a changed price, a new day and another store', () => {
    for (const change of [{ price: 3.59 }, { date: '2026-12-23' }, { store: 'Walmart' }, { store: '' }]) {
      const next = { ...kroger, ...change };
      expect(appendPrice([kroger], next)).toEqual([kroger, next]);
    }
  });

  it('compares with the latest entry of the same store, not the last entry', () => {
    const walmart = { store: 'Walmart', price: 3.29, date: TODAY };
    expect(appendPrice([kroger, walmart], kroger)).toEqual([kroger, walmart]);

    const raised = { ...kroger, price: 3.59 };
    expect(appendPrice([kroger, raised], kroger)).toEqual([kroger, raised, kroger]);
  });

  it('records 0 but no blank, negative or non-finite price', () => {
    expect(appendPrice([], { ...kroger, price: 0 })).toHaveLength(1);
    for (const price of [null, undefined, '', '3.49', -1, NaN, Infinity]) {
      expect(appendPrice([kroger], { ...kroger, price })).toEqual([kroger]);
    }
  });

  it('passes over malformed entries', () => {
    expect(appendPrice([kroger, null, 'x', 7], kroger)).toEqual([kroger, null, 'x', 7]);
  });

  it('returns a new array and leaves the given one alone', () => {
    const history = Object.freeze([kroger]);
    expect(appendPrice(history, kroger)).not.toBe(history);
    expect(appendPrice(history, { ...kroger, price: 1 })).toHaveLength(2);
    expect(history).toEqual([kroger]);
  });

  it('keeps at most 200 entries, dropping the oldest', () => {
    const full = Array.from({ length: 200 }, (_, i) => ({ store: 'Kroger', price: i, date: '2026-01-01' }));
    const next = appendPrice(full, kroger);
    expect(next).toHaveLength(200);
    expect(next[0]).toEqual(full[1]);
    expect(next.at(-1)).toEqual(kroger);
    // An over-long history is trimmed even when nothing is added.
    expect(appendPrice([...full, kroger], { ...kroger, price: null })).toHaveLength(200);
  });
});

describe('price history on item saves', () => {
  const ITEM_ID = new ObjectId();
  const FAKE = [{ store: 'Fake', price: 0.01, date: '2020-01-01' }];
  let userId;
  let token;

  const stored = () => db.ingredients.docs.find((doc) => doc._id.equals(ITEM_ID));
  const seed = (extra) => {
    db.ingredients = fakeCollection([{ _id: ITEM_ID, userId, name: 'Oats', price: 5, ...extra }]);
  };
  const send = async (handler, method, body, query) => {
    const res = fakeRes();
    await handler(fakeReq({ method, token, body, query }), res);
    return res;
  };
  const post = (body) => send(itemsHandler, 'POST', { name: 'Oats', ...body });
  const put = (body) => send(itemHandler, 'PUT', { name: 'Oats', ...body }, { id: ITEM_ID.toString() });

  beforeEach(() => {
    // 23:30 on the 21st in New York is already the 22nd in UTC.
    vi.useFakeTimers({ now: new Date('2026-12-21T23:30:00-05:00'), toFake: ['Date'] });
    const me = new ObjectId();
    userId = me.toString();
    db.users = [{ _id: me, name: 'Cook' }];
    token = jwt.sign({ userId }, 'test-secret', { expiresIn: '1h' });
    seed({ priceHistory: [kroger] });
  });

  afterEach(() => { vi.useRealTimers(); });

  it('POST starts the history and ignores one the client sends', async () => {
    const res = await post({ store: 'Kroger', price: '3.49', priceHistory: FAKE });
    expect(res.code).toBe(201);
    expect(res.body.ingredient.priceHistory).toEqual([kroger]);
    expect(db.ingredients.docs.at(-1).priceHistory).toEqual([kroger]);
  });

  it('POST without a price stores an empty history', async () => {
    const res = await post({ store: 'Kroger', price: '' });
    expect(res.body.ingredient.priceHistory).toEqual([]);
  });

  it('PUT ignores a history the client sends and keeps the stored one', async () => {
    const res = await put({ store: 'Kroger', price: 2, priceHistory: FAKE });
    expect(res.code).toBe(200);
    expect(res.body.ingredient.priceHistory).toEqual([kroger, { ...kroger, price: 2 }]);
    expect(stored().priceHistory).toEqual([kroger, { ...kroger, price: 2 }]);
  });

  it('PUT adds nothing for the same price, and one entry for a new one', async () => {
    await put({ store: 'Kroger', price: 3.49 });
    expect(stored().priceHistory).toEqual([kroger]);
    await put({ store: 'Kroger', price: 3.59 });
    expect(stored().priceHistory).toEqual([kroger, { ...kroger, price: 3.59 }]);
  });

  it('PUT with a cleared price keeps the history', async () => {
    await put({ store: 'Kroger', price: '' });
    expect(stored()).toMatchObject({ price: null, priceHistory: [kroger] });
  });

  it('PUT gives an old item exactly one entry', async () => {
    for (const extra of [{}, { priceHistory: null }, { priceHistory: 'x' }]) {
      seed(extra);
      await put({ store: 'Kroger', price: 3.49 });
      expect(stored().priceHistory).toEqual([kroger]);
    }
  });

  it('takes the store from the Product URL when Store is blank, else records none', async () => {
    seed();
    await put({ price: 1.99, productUrl: 'https://www.heb.com/x' });
    await put({ price: 1.99 });
    expect(stored().priceHistory.map((entry) => entry.store)).toEqual(['H-E-B', '']);
  });

  it('PUT to another user\'s item answers 404 and changes nothing', async () => {
    seed({ userId: 'someone-else', priceHistory: [kroger] });
    const res = await put({ store: 'Kroger', price: 1 });
    expect(res.code).toBe(404);
    expect(stored()).toMatchObject({ price: 5, priceHistory: [kroger] });
    for (const call of db.ingredients.calls) expect(call.filter.userId).toBe(userId);
  });
});
