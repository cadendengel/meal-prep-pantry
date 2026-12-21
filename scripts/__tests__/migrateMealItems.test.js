import { describe, it, expect } from 'vitest';
import { ObjectId } from 'mongodb';
import { run, hostOf, parseArgs } from '../migrate-meal-items.js';

function matches(doc, filter) {
  return Object.entries(filter).every(([key, value]) => (
    value instanceof ObjectId ? value.equals(doc[key]) : doc[key] === value
  ));
}

// A deep copy that keeps ObjectIds (structuredClone turns them into plain objects).
function clone(value) {
  if (value instanceof ObjectId) return new ObjectId(value.toHexString());
  if (Array.isArray(value)) return value.map(clone);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, clone(entry)]));
  }
  return value;
}

// An in-memory db that records every write call and applies $set.
function fakeDb(collections) {
  const calls = [];
  const data = {
    meals: clone(collections.meals ?? []),
    ingredients: clone(collections.ingredients ?? []),
  };

  function collection(name) {
    const docs = data[name];
    return {
      find: (filter) => ({ toArray: async () => clone(docs.filter((doc) => matches(doc, filter))) }),
      distinct: async (field) => [...new Set(docs.map((doc) => doc[field]))],
      insertOne: async (doc) => {
        calls.push({ op: 'insertOne', collection: name, doc });
        docs.push(clone(doc));
        return { insertedId: doc._id };
      },
      updateOne: async (filter, update) => {
        calls.push({ op: 'updateOne', collection: name, filter, update });
        const doc = docs.find((entry) => matches(entry, filter));
        if (doc) Object.assign(doc, clone(update.$set));
        return { matchedCount: doc ? 1 : 0 };
      },
      deleteOne: async () => { calls.push({ op: 'deleteOne', collection: name }); },
      deleteMany: async () => { calls.push({ op: 'deleteMany', collection: name }); },
      replaceOne: async () => { calls.push({ op: 'replaceOne', collection: name }); },
    };
  }

  return { databaseName: 'mealprep_test', collection, calls, data };
}

const RICE_ID = new ObjectId('a'.repeat(24));
const MEAL_1 = new ObjectId('1'.repeat(24));
const MEAL_2 = new ObjectId('2'.repeat(24));
const OTHER_MEAL = new ObjectId('3'.repeat(24));

function seed() {
  return {
    meals: [
      {
        _id: MEAL_1,
        userId: 'u1',
        name: 'Bowl',
        updatedAt: '2025-01-01T00:00:00.000Z',
        ingredients: [
          { id: 'r1', name: 'rice', caloriesPerServing: 130, servingsUsed: 1, servingSizeUnit: 'g' },
          { id: 'r2', name: 'Salsa', caloriesPerServing: 10, servingsUsed: 2, servingSizeUnit: 'serving' },
        ],
      },
      {
        _id: MEAL_2,
        userId: 'u1',
        name: 'Tacos',
        ingredients: [{ id: 'r3', name: 'Salsa', caloriesPerServing: 10, servingsUsed: 1, servingSizeUnit: 'serving' }],
      },
      {
        _id: OTHER_MEAL,
        userId: 'u2',
        name: 'Other',
        ingredients: [{ id: 'r9', name: 'Rice', caloriesPerServing: 130, servingsUsed: 1 }],
      },
    ],
    ingredients: [
      { _id: RICE_ID, userId: 'u1', name: 'Rice', brand: '', caloriesPerServing: 130, servingSizeUnit: 'g' },
    ],
  };
}

function lines() {
  const out = [];
  const log = (line) => out.push(line);
  return { out, log };
}

describe('run', () => {
  it('prints the database and host first and writes nothing in a dry run (AC-7)', async () => {
    const db = fakeDb(seed());
    const { out, log } = lines();
    const { totals } = await run({ db, apply: false, log, host: 'cluster0.example.net' });

    expect(out[0]).toBe('Database: mealprep_test on cluster0.example.net');
    expect(db.calls).toEqual([]);
    expect(db.data.meals).toEqual(seed().meals);
    // u1: rice by name, Salsa new then shared by name; u2: Rice new.
    expect(totals).toMatchObject({ linkedByName: 2, newItems: 2 });
    expect(out.join('\n')).toContain('Dry run: nothing was written.');
    expect(out.join('\n')).toMatch(/link \(new item\): meal "Bowl"/);
  });

  it('inserts new items with userId and updates each changed meal by _id and userId (AC-8)', async () => {
    const db = fakeDb(seed());
    const { log } = lines();
    const { users } = await run({ db, apply: true, log });

    const inserts = db.calls.filter((call) => call.op === 'insertOne');
    const updates = db.calls.filter((call) => call.op === 'updateOne');
    expect(db.calls.some((call) => /delete|replace/.test(call.op))).toBe(false);

    expect(inserts.map((call) => call.doc.userId)).toEqual(['u1', 'u2']);
    const inserted = inserts[0].doc;
    expect(inserts[0].collection).toBe('ingredients');
    expect(inserted).toMatchObject({ userId: 'u1', name: 'Salsa', brand: '', notes: '' });
    expect(inserted._id).toBeInstanceOf(ObjectId);
    expect(typeof inserted.createdAt).toBe('string');
    expect(inserted.updatedAt).toBe(inserted.createdAt);

    expect(updates.map((call) => [call.collection, call.filter.userId])).toEqual([['meals', 'u1'], ['meals', 'u1'], ['meals', 'u2']]);
    for (const call of updates) {
      expect(Object.keys(call.filter).sort()).toEqual(['_id', 'userId']);
      expect(Object.keys(call.update)).toEqual(['$set']);
      expect(Object.keys(call.update.$set)).toEqual(['ingredients']);
    }
    expect(updates[0].filter._id.equals(MEAL_1)).toBe(true);
    expect(updates[1].filter._id.equals(MEAL_2)).toBe(true);

    const salsaId = inserted._id.toHexString();
    const [bowl, tacos, other] = db.data.meals;
    expect(bowl.ingredients.map((row) => row.itemId)).toEqual([RICE_ID.toHexString(), salsaId]);
    expect(bowl.ingredients[0]).toEqual({ ...seed().meals[0].ingredients[0], itemId: RICE_ID.toHexString() });
    expect(bowl.updatedAt).toBe('2025-01-01T00:00:00.000Z');
    expect(tacos.ingredients[0].itemId).toBe(salsaId);
    // u2 has no item named Rice of their own, so a new item is planned for them.
    expect(other.ingredients[0].itemId).toBe(users[1].newItems[0].id);
  });

  it('writes nothing on a second --apply (AC-8)', async () => {
    const db = fakeDb(seed());
    await run({ db, apply: true, log: () => {} });
    db.calls.length = 0;

    const { totals } = await run({ db, apply: true, log: () => {} });
    expect(db.calls).toEqual([]);
    expect(totals).toMatchObject({ linkedBySource: 0, linkedByBarcode: 0, linkedByName: 0, newItems: 0 });
  });

  it('with userId reads and writes only that user', async () => {
    const db = fakeDb(seed());
    await run({ db, apply: true, userId: 'u2', log: () => {} });

    expect(db.calls.length).toBeGreaterThan(0);
    for (const call of db.calls) {
      if (call.op === 'insertOne') expect(call.doc.userId).toBe('u2');
      if (call.op === 'updateOne') expect(call.filter.userId).toBe('u2');
    }
    expect(db.data.meals.slice(0, 2)).toEqual(seed().meals.slice(0, 2));
    // u1's Rice item is not used for u2's row.
    expect(db.data.meals[2].ingredients[0].itemId).not.toBe(RICE_ID.toHexString());
  });

  it('skips user ids that are not non-empty strings', async () => {
    const data = seed();
    data.meals.push({ _id: new ObjectId(), userId: null, name: 'Orphan', ingredients: [{ id: 'x', name: 'Rice' }] });
    const db = fakeDb(data);
    await run({ db, apply: true, log: () => {} });
    expect(db.data.meals[3].ingredients[0]).not.toHaveProperty('itemId');
  });
});

describe('hostOf', () => {
  it('drops the scheme, credentials, database and options', () => {
    expect(hostOf('mongodb+srv://user:p%40ss@cluster0.abc.mongodb.net/mealprep?retryWrites=true')).toBe('cluster0.abc.mongodb.net');
    expect(hostOf('mongodb://127.0.0.1:27017/')).toBe('127.0.0.1:27017');
    expect(hostOf('mongodb://a:b@h1:1,h2:2/?replicaSet=x')).toBe('h1:1,h2:2');
    expect(hostOf(undefined)).toBe('unknown host');
  });

  it('never prints a password', () => {
    expect(hostOf('mongodb://admin:s3cret@db.example.com')).not.toContain('s3cret');
  });
});

describe('parseArgs', () => {
  it('reads --apply and --user', () => {
    expect(parseArgs([])).toEqual({ apply: false });
    expect(parseArgs(['--apply', '--user', 'abc'])).toEqual({ apply: true, userId: 'abc' });
  });

  it('rejects unknown arguments and --user without a value', () => {
    expect(() => parseArgs(['--aply'])).toThrow(/Unknown argument/);
    expect(() => parseArgs(['--user'])).toThrow(/--user needs/);
    expect(() => parseArgs(['--user', '--apply'])).toThrow(/--user needs/);
  });
});
