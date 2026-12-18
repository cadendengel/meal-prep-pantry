import { describe, it, expect } from 'vitest';
import { compareByName, sortByName } from '../sortByName.js';

const names = (items) => items.map((i) => i.name);

describe('sortByName', () => {
  it('orders names ignoring case', () => {
    const sorted = sortByName([{ name: 'Zucchini' }, { name: 'apple' }, { name: 'Bread' }]);
    expect(names(sorted)).toEqual(['apple', 'Bread', 'Zucchini']);
  });

  it('puts lowercase first on an exact case tie, whatever the input order', () => {
    expect(names(sortByName([{ name: 'Apple' }, { name: 'apple' }]))).toEqual(['apple', 'Apple']);
    expect(names(sortByName([{ name: 'apple' }, { name: 'Apple' }]))).toEqual(['apple', 'Apple']);
  });

  it('does not throw on missing, null or non-string names and sorts the empty ones first', () => {
    const items = [{ name: 'Bread' }, { name: 42 }, {}, { name: null }, { name: 'apple' }];
    let sorted;
    expect(() => { sorted = sortByName(items); }).not.toThrow();
    expect(sorted).toHaveLength(5);
    // undefined, null and 42 are all treated as '' and come before real names.
    expect(sorted.slice(3).map((i) => i.name)).toEqual(['apple', 'Bread']);
    expect(sorted.slice(0, 3).map((i) => i.name)).toEqual(expect.arrayContaining([undefined, null, 42]));
  });

  it('tolerates null or undefined entries', () => {
    expect(() => sortByName([null, { name: 'a' }, undefined])).not.toThrow();
  });

  it('returns a new array and leaves the input alone', () => {
    const input = [{ name: 'Zucchini' }, { name: 'apple' }];
    const copy = [...input];
    const sorted = sortByName(input);
    expect(sorted).not.toBe(input);
    expect(input).toEqual(copy);
    expect(input[0]).toBe(copy[0]);
  });

  it('returns [] for input that is not an array', () => {
    expect(sortByName(undefined)).toEqual([]);
    expect(sortByName(null)).toEqual([]);
    expect(sortByName('apple')).toEqual([]);
    expect(sortByName({ length: 1 })).toEqual([]);
  });
});

describe('compareByName', () => {
  it('compares like localeCompare in en', () => {
    expect(compareByName({ name: 'apple' }, { name: 'Bread' })).toBeLessThan(0);
    expect(compareByName({ name: 'Zucchini' }, { name: 'Bread' })).toBeGreaterThan(0);
    expect(compareByName({ name: 'a' }, { name: 'a' })).toBe(0);
  });

  it('treats a bad name as the empty string', () => {
    expect(compareByName({}, { name: 'a' })).toBeLessThan(0);
    expect(compareByName({ name: null }, { name: 42 })).toBe(0);
  });
});
