import { describe, it, expect, beforeEach } from 'vitest';
import { ObjectId } from 'mongodb';
import { fakeRecords } from './handlerFakes.js';

const ANN = new ObjectId();
const BEN = new ObjectId();

let docs;
let records;

beforeEach(() => {
  docs = [
    { _id: ANN, email: 'ann@example.com', tokenHash: 'a', team: 'red', password: 'hash-a' },
    { _id: BEN, email: 'ben@example.com', tokenHash: 'b', team: 'red', password: 'hash-b' },
  ];
  records = fakeRecords(docs);
});

describe('fakeRecords filters', () => {
  it.each([
    ['email', 'ben@example.com'],
    ['tokenHash', 'b'],
  ])('returns only the document with that %s', async (field, value) => {
    expect((await records.findOne({ [field]: value }))._id).toBe(BEN);
    expect(await records.deleteMany({ [field]: value })).toEqual({ deletedCount: 1 });
    expect(docs.map((doc) => doc._id)).toEqual([ANN]);
  });

  it('needs every field of the filter to match', async () => {
    expect((await records.findOne({ team: 'red', tokenHash: 'b' }))._id).toBe(BEN);
    expect(await records.findOne({ email: 'ann@example.com', tokenHash: 'b' })).toBeNull();
  });

  it('compares ObjectIds by value, never with their string form', async () => {
    expect((await records.findOne({ _id: new ObjectId(BEN.toString()) }))._id).toBe(BEN);
    expect(await records.findOne({ _id: BEN.toString() })).toBeNull();
    const byString = fakeRecords([{ userId: BEN.toString() }]);
    expect(await byString.findOne({ userId: BEN })).toBeNull();
  });

  it('gives null when nothing matches', async () => {
    expect(await records.findOne({ email: 'nobody@example.com' })).toBeNull();
    expect(await records.findOneAndUpdate({ _id: new ObjectId() }, { $set: { team: 'blue' } })).toBeNull();
    expect(await fakeRecords().findOne({ email: 'ann@example.com' })).toBeNull();
  });
});

describe('fakeRecords projections', () => {
  it('drops the fields named with 0', async () => {
    const found = await records.findOne({ _id: ANN }, { projection: { password: 0 } });
    expect(found).toEqual({ _id: ANN, email: 'ann@example.com', tokenHash: 'a', team: 'red' });
  });

  it('keeps only the fields named with 1, and _id', async () => {
    const found = await records.findOne({ _id: ANN }, { projection: { team: 1 } });
    expect(found).toEqual({ _id: ANN, team: 'red' });
  });

  it('applies to the document findOneAndUpdate returns, not the stored one', async () => {
    const updated = await records.findOneAndUpdate(
      { _id: ANN },
      { $set: { team: 'blue' } },
      { returnDocument: 'after', projection: { team: 1 } }
    );
    expect(updated).toEqual({ _id: ANN, team: 'blue' });
    expect(docs[0].password).toBe('hash-a');
  });

  it.each([
    ['without a projection', undefined],
    ['with one', { projection: { password: 0 } }],
  ])('returns a copy %s', async (_name, options) => {
    const found = await records.findOne({ _id: ANN }, options);
    found.team = 'changed';
    expect(docs[0].team).toBe('red');
  });
});

describe('fakeRecords writes', () => {
  it('applies $set to the given array and returns the new values with returnDocument after', async () => {
    const updated = await records.findOneAndUpdate(
      { _id: ANN },
      { $set: { team: 'blue' } },
      { returnDocument: 'after' }
    );
    expect(updated.team).toBe('blue');
    expect(docs[0].team).toBe('blue');
    updated.team = 'changed';
    expect(docs[0].team).toBe('blue');
  });

  it('returns the document as it was by default', async () => {
    const before = await records.findOneAndUpdate({ _id: ANN }, { $set: { team: 'blue' } });
    expect(before.team).toBe('red');
    expect(docs[0].team).toBe('blue');
  });

  it('removes one match with deleteOne and every match with deleteMany', async () => {
    expect(await records.deleteOne({ team: 'red' })).toEqual({ deletedCount: 1 });
    expect(docs.map((doc) => doc._id)).toEqual([BEN]);

    docs.push({ _id: ANN, team: 'red' });
    expect(await records.deleteMany({ team: 'red' })).toEqual({ deletedCount: 2 });
    expect(docs).toEqual([]);

    expect(await records.deleteOne({ team: 'red' })).toEqual({ deletedCount: 0 });
    expect(await records.deleteMany({ team: 'red' })).toEqual({ deletedCount: 0 });
  });

  it('sees documents the test seeds after it was made', async () => {
    docs.splice(0, docs.length, { _id: ANN, email: 'new@example.com' });
    expect(await records.findOne({ email: 'new@example.com' })).toEqual(docs[0]);
  });
});

describe('fakeRecords unsupported queries', () => {
  it.each([
    [{ expiresAt: { $gt: new Date() } }, 'expiresAt'],
    [{ $or: [{ team: 'red' }] }, '$or'],
    // The first field matches nothing: the second must still be refused.
    [{ team: 'none', tokenHash: { $in: ['a'] } }, 'tokenHash'],
  ])('rejects the filter %j in every method', async (filter, name) => {
    // Empty too, so the error does not depend on a document being looked at.
    for (const fake of [records, fakeRecords()]) {
      await expect(fake.findOne(filter)).rejects.toThrow(name);
      await expect(fake.findOneAndUpdate(filter, { $set: { team: 'blue' } })).rejects.toThrow(name);
      await expect(fake.deleteOne(filter)).rejects.toThrow(name);
      await expect(fake.deleteMany(filter)).rejects.toThrow(name);
    }
    expect(docs).toHaveLength(2);
  });

  it.each([
    [{ $inc: { logins: 1 } }, '$inc'],
    [{ $set: { team: 'blue' }, $unset: { password: '' } }, '$unset'],
    [{ team: 'blue' }, 'team'],
    [{}, 'no operator'],
  ])('rejects the update %j and writes nothing', async (update, name) => {
    await expect(records.findOneAndUpdate({ _id: ANN }, update)).rejects.toThrow(name);
    await expect(fakeRecords().findOneAndUpdate({ _id: ANN }, update)).rejects.toThrow(name);
    expect(docs[0]).toMatchObject({ team: 'red', password: 'hash-a' });
  });
});
