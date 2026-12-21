import { vi } from 'vitest';
import { ObjectId } from 'mongodb';

// The fakes the API handler tests share.

// A header is set only when its value is given; null counts as not given.
// query is set only when given, for handlers that read route params.
export function fakeReq({ method = 'POST', body, ip, token, host, query } = {}) {
  const headers = {};
  if (ip) headers['x-forwarded-for'] = ip;
  if (token) headers.authorization = `Bearer ${token}`;
  if (host) headers.host = host;
  const req = { method, headers, body };
  if (query) req.query = query;
  return req;
}

// Spies that also record, so a test can assert on the calls or read
// res.code, res.body and res.headers.
export function fakeRes() {
  const res = {
    code: undefined,
    body: undefined,
    headers: {},
    status: vi.fn((code) => { res.code = code; return res; }),
    json: vi.fn((data) => { res.body = data; return res; }),
    setHeader: vi.fn((name, value) => { res.headers[name] = value; }),
    end: vi.fn(() => res),
  };
  return res;
}

// Stands in for the rateLimits collection: just the two calls the limiter
// makes, so no database is needed.
export function fakeRateLimits(...initial) {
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

// Stands in for a userId-owned collection such as meals or ingredients:
// find, findOne, insertOne, findOneAndUpdate and deleteOne, each matching on userId
// (and _id when given). Every filter is recorded in calls.
export function fakeCollection(initial = []) {
  const docs = initial.map((doc) => ({ ...doc }));
  const calls = [];
  const matches = (filter) => (doc) => (filter.userId === undefined || doc.userId === filter.userId)
    && (filter._id === undefined || filter._id.equals(doc._id));

  return {
    docs,
    calls,
    find(filter) {
      calls.push({ op: 'find', filter });
      const matched = docs.filter(matches(filter)).map((doc) => ({ ...doc }));
      return {
        sort() { return this; },
        toArray: async () => matched,
      };
    },
    async findOne(filter) {
      calls.push({ op: 'findOne', filter });
      const doc = docs.find(matches(filter));
      return doc ? { ...doc } : null;
    },
    async insertOne(doc) {
      calls.push({ op: 'insertOne', doc });
      doc._id = new ObjectId();
      docs.push({ ...doc });
      return { insertedId: doc._id };
    },
    async findOneAndUpdate(filter, update) {
      calls.push({ op: 'findOneAndUpdate', filter });
      const doc = docs.find(matches(filter));
      if (!doc) return null;
      Object.assign(doc, update.$set);
      return { ...doc };
    },
    async deleteOne(filter) {
      calls.push({ op: 'deleteOne', filter });
      const index = docs.findIndex(matches(filter));
      if (index === -1) return { deletedCount: 0 };
      docs.splice(index, 1);
      return { deletedCount: 1 };
    },
  };
}

// Stands in for the shared products cache: findOne and an upserting
// updateOne keyed by _id. Every call is recorded in calls; set failNext to
// make the next call throw, as a database error would.
export function fakeProducts(...initial) {
  const docs = new Map(initial.map((doc) => [doc._id, { ...doc }]));
  const calls = [];
  const fake = {
    docs,
    calls,
    failNext: false,
    maybeFail() {
      if (!fake.failNext) return;
      fake.failNext = false;
      throw new Error('database unavailable');
    },
    async findOne(filter) {
      calls.push({ op: 'findOne', filter });
      fake.maybeFail();
      const doc = docs.get(filter._id);
      return doc ? structuredClone(doc) : null;
    },
    async updateOne(filter, update, options) {
      calls.push({ op: 'updateOne', filter, update, options });
      fake.maybeFail();
      const doc = docs.get(filter._id);
      if (doc) Object.assign(doc, structuredClone(update.$set));
      else if (options?.upsert) docs.set(filter._id, { _id: filter._id, ...structuredClone(update.$set) });
      return { matchedCount: doc ? 1 : 0, upsertedCount: !doc && options?.upsert ? 1 : 0 };
    },
  };
  return fake;
}
