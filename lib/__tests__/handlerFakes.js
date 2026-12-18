import { vi } from 'vitest';

// The fakes the API handler tests share.

// A header is set only when its value is given; null counts as not given.
export function fakeReq({ method = 'POST', body, ip, token, host } = {}) {
  const headers = {};
  if (ip) headers['x-forwarded-for'] = ip;
  if (token) headers.authorization = `Bearer ${token}`;
  if (host) headers.host = host;
  return { method, headers, body };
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
