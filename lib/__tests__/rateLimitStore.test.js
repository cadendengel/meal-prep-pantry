import { describe, it, expect } from 'vitest';
import { consumeWindow, resetWindow } from '../rateLimitStore.js';

// Stands in for the rateLimits collection: just the three calls the limiter
// makes, so no database is needed.
function fakeCollection(...initial) {
  const docs = new Map(initial.map((doc) => [doc._id, { ...doc }]));

  return {
    docs,
    async findOneAndUpdate(filter, update, options) {
      const doc = docs.get(filter._id);
      if (!doc || !(doc.expiresAt > filter.expiresAt.$gt)) return null;
      const before = { ...doc };
      doc.count += update.$inc.count;
      return options?.returnDocument === 'after' ? { ...doc } : before;
    },
    async updateOne(filter, update, options) {
      const doc = docs.get(filter._id);
      if (doc && doc.expiresAt <= filter.expiresAt.$lte) Object.assign(doc, update.$set);
      // As in MongoDB: an upsert that matches nothing inserts, and the _id
      // must still be unique.
      else if (doc && options?.upsert) throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
      else if (options?.upsert) docs.set(filter._id, { _id: filter._id, ...update.$set });
    },
    async deleteOne(filter) {
      return { deletedCount: docs.delete(filter._id) ? 1 : 0 };
    },
  };
}

const now = Date.UTC(2026, 0, 1);
const windowMs = 60000;

describe('consumeWindow', () => {
  it('starts a window on the first attempt', async () => {
    const collection = fakeCollection();

    const result = await consumeWindow(collection, 'k', { max: 2, windowMs, now });

    expect(result).toEqual({ limited: false, retryAfterSeconds: 0 });
    expect(collection.docs.get('k')).toEqual({ _id: 'k', count: 1, expiresAt: new Date(now + windowMs) });
  });

  it('allows attempts up to max and limits the next one', async () => {
    const collection = fakeCollection();
    const options = { max: 2, windowMs, now };

    expect(await consumeWindow(collection, 'k', options)).toEqual({ limited: false, retryAfterSeconds: 0 });
    expect(await consumeWindow(collection, 'k', options)).toEqual({ limited: false, retryAfterSeconds: 0 });
    expect(await consumeWindow(collection, 'k', options)).toEqual({ limited: true, retryAfterSeconds: 60 });
  });

  it('counts the retry time down from the first attempt, rounding up', async () => {
    const collection = fakeCollection();
    await consumeWindow(collection, 'k', { max: 1, windowMs, now });

    const result = await consumeWindow(collection, 'k', { max: 1, windowMs, now: now + 30500 });

    expect(result).toEqual({ limited: true, retryAfterSeconds: 30 });
    expect(collection.docs.get('k').expiresAt).toEqual(new Date(now + windowMs));
  });

  it('starts over when a window has expired but the document is still there', async () => {
    const collection = fakeCollection({ _id: 'k', count: 5, expiresAt: new Date(now) });

    const result = await consumeWindow(collection, 'k', { max: 1, windowMs, now });

    expect(result).toEqual({ limited: false, retryAfterSeconds: 0 });
    expect(collection.docs.get('k')).toEqual({ _id: 'k', count: 1, expiresAt: new Date(now + windowMs) });
  });

  it('counts keys independently', async () => {
    const collection = fakeCollection();
    const options = { max: 1, windowMs, now };
    await consumeWindow(collection, 'a', options);
    expect((await consumeWindow(collection, 'a', options)).limited).toBe(true);

    expect((await consumeWindow(collection, 'b', options)).limited).toBe(false);
  });

  it('defaults now to the current time', async () => {
    const collection = fakeCollection();
    const before = Date.now();

    await consumeWindow(collection, 'k', { max: 1, windowMs });

    const expiresAt = collection.docs.get('k').expiresAt.getTime();
    expect(expiresAt).toBeGreaterThanOrEqual(before + windowMs);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + windowMs);
  });

  it.each([
    ['no document', []],
    ['an expired document', [{ _id: 'k', count: 5, expiresAt: new Date(now) }]],
  ])('counts every one of several simultaneous attempts, starting from %s', async (_label, initial) => {
    const collection = fakeCollection(...initial);

    const results = await Promise.all(
      Array.from({ length: 5 }, () => consumeWindow(collection, 'k', { max: 2, windowMs, now }))
    );

    expect(results.filter((r) => !r.limited)).toHaveLength(2);
    expect(collection.docs.get('k').count).toBe(5);
  });

  it('gives up after one retry', async () => {
    const collection = fakeCollection();
    let upserts = 0;
    collection.updateOne = async () => {
      upserts += 1;
      throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
    };

    await expect(consumeWindow(collection, 'k', { max: 1, windowMs, now })).rejects.toMatchObject({ code: 11000 });
    expect(upserts).toBe(2);
  });

  it('throws any other database error without retrying', async () => {
    const collection = fakeCollection();
    let upserts = 0;
    collection.updateOne = async () => {
      upserts += 1;
      throw new Error('connection lost');
    };

    await expect(consumeWindow(collection, 'k', { max: 1, windowMs, now })).rejects.toThrow('connection lost');
    expect(upserts).toBe(1);
  });
});

describe('resetWindow', () => {
  const options = { max: 1, windowMs, now };

  it('starts a new window for the key and leaves other keys alone', async () => {
    const collection = fakeCollection();
    for (const key of ['a', 'a', 'b', 'b']) await consumeWindow(collection, key, options);

    await resetWindow(collection, 'a');

    expect(collection.docs.has('a')).toBe(false);
    expect(await consumeWindow(collection, 'a', options)).toEqual({ limited: false, retryAfterSeconds: 0 });
    expect(collection.docs.get('a').count).toBe(1);
    expect(collection.docs.get('b').count).toBe(2);
  });

  it('resolves for an unknown key', async () => {
    const collection = fakeCollection({ _id: 'b', count: 3, expiresAt: new Date(now + windowMs) });

    await expect(resetWindow(collection, 'unknown')).resolves.toBeUndefined();

    expect(collection.docs.get('b').count).toBe(3);
  });

  it('passes a database error on to the caller', async () => {
    const collection = fakeCollection();
    collection.deleteOne = async () => { throw new Error('connection lost'); };

    await expect(resetWindow(collection, 'a')).rejects.toThrow('connection lost');
  });
});
