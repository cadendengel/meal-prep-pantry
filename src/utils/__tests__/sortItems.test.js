import { describe, it, expect } from 'vitest';
import { sortItems, ITEM_SORTS, DEFAULT_ITEM_SORT } from '../sortItems.js';

const names = (items) => items.map((i) => i?.name);

// The AC-3 fixture: mixed case, one item with no calories.
const FRUIT = [
  { name: 'Cherry', caloriesPerServing: null, proteinPerServing: 1, price: 2 },
  { name: 'Apple', caloriesPerServing: 50, proteinPerServing: 0.5, price: 3 },
  { name: 'banana', caloriesPerServing: 200, proteinPerServing: 2, price: 1 },
];

describe('ITEM_SORTS', () => {
  it('lists the six options with name A-Z as the default', () => {
    expect(ITEM_SORTS.map((s) => s.key)).toEqual(['name-asc', 'name-desc', 'calories', 'protein', 'price', 'updated']);
    expect(ITEM_SORTS.map((s) => s.label)).toEqual([
      'Name A-Z',
      'Name Z-A',
      'Calories per serving (high to low)',
      'Protein per serving (high to low)',
      'Price (low to high)',
      'Recently updated',
    ]);
    expect(DEFAULT_ITEM_SORT).toBe('name-asc');
  });
});

describe('sortItems', () => {
  it('sorts by name A-Z ignoring case', () => {
    expect(names(sortItems(FRUIT, 'name-asc'))).toEqual(['Apple', 'banana', 'Cherry']);
  });

  it('sorts by name Z-A ignoring case', () => {
    expect(names(sortItems(FRUIT, 'name-desc'))).toEqual(['Cherry', 'banana', 'Apple']);
  });

  it('sorts calories high to low with the missing value last', () => {
    expect(names(sortItems(FRUIT, 'calories'))).toEqual(['banana', 'Apple', 'Cherry']);
  });

  it('sorts protein high to low', () => {
    expect(names(sortItems(FRUIT, 'protein'))).toEqual(['banana', 'Cherry', 'Apple']);
  });

  it('sorts price low to high', () => {
    expect(names(sortItems(FRUIT, 'price'))).toEqual(['banana', 'Cherry', 'Apple']);
  });

  it('sorts by updatedAt newest first, falling back to createdAt, with neither last', () => {
    const items = [
      { name: 'Old', updatedAt: '2026-01-01T00:00:00.000Z', createdAt: '2025-01-01T00:00:00.000Z' },
      { name: 'No dates' },
      { name: 'Created only', createdAt: '2026-06-01T00:00:00.000Z' },
      { name: 'New', updatedAt: '2026-12-01T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z' },
      { name: 'Bad date', updatedAt: 'not a date' },
    ];
    expect(names(sortItems(items, 'updated'))).toEqual(['New', 'Created only', 'Old', 'Bad date', 'No dates']);
  });

  it('uses createdAt when updatedAt is null or unparseable', () => {
    const items = [
      { name: 'A', updatedAt: null, createdAt: '2026-01-01T00:00:00.000Z' },
      { name: 'B', updatedAt: 'garbage', createdAt: '2026-02-01T00:00:00.000Z' },
    ];
    expect(names(sortItems(items, 'updated'))).toEqual(['B', 'A']);
  });

  it('counts numeric strings and 0 as values; null, missing, blank, NaN and booleans go last', () => {
    const items = [
      { name: 'Missing' },
      { name: 'Null', caloriesPerServing: null },
      { name: 'Zero', caloriesPerServing: 0 },
      { name: 'String', caloriesPerServing: '120' },
      { name: 'Blank', caloriesPerServing: '' },
      { name: 'Words', caloriesPerServing: 'lots' },
      { name: 'NaN', caloriesPerServing: NaN },
      { name: 'Bool', caloriesPerServing: true },
      { name: 'Number', caloriesPerServing: 80 },
    ];
    const sorted = names(sortItems(items, 'calories'));
    expect(sorted.slice(0, 3)).toEqual(['String', 'Number', 'Zero']);
    // The missing group is in name order.
    expect(sorted.slice(3)).toEqual(['Blank', 'Bool', 'Missing', 'NaN', 'Null', 'Words']);
  });

  it('puts 0 first on price low to high', () => {
    const items = [{ name: 'Paid', price: 4 }, { name: 'Free', price: 0 }, { name: 'Unknown' }];
    expect(names(sortItems(items, 'price'))).toEqual(['Free', 'Paid', 'Unknown']);
  });

  it('breaks number ties by name', () => {
    const items = [{ name: 'b', price: 1 }, { name: 'C', price: 1 }, { name: 'a', price: 1 }];
    expect(names(sortItems(items, 'price'))).toEqual(['a', 'b', 'C']);
  });

  it('puts items with no name last in both name directions', () => {
    const items = [{ name: 'Bread' }, {}, { name: null }, { name: '  ' }, { name: 42 }, { name: 'apple' }];
    expect(names(sortItems(items, 'name-asc')).slice(0, 2)).toEqual(['apple', 'Bread']);
    expect(names(sortItems(items, 'name-desc')).slice(0, 2)).toEqual(['Bread', 'apple']);
    expect(sortItems(items, 'name-desc')).toHaveLength(6);
  });

  it('sorts old records missing name, brand, numbers and dates without throwing', () => {
    const old = [
      { id: 1 },
      { id: 2, name: 'Rice', price: 2 },
      { id: 3, brand: 'Acme' },
      { id: 4, name: 'Oats', caloriesPerServing: 150, updatedAt: '2026-03-01T00:00:00.000Z' },
      null,
      undefined,
    ];
    for (const { key } of ITEM_SORTS) {
      let sorted;
      expect(() => { sorted = sortItems(old, key); }).not.toThrow();
      expect(sorted).toHaveLength(old.length);
    }
    expect(sortItems(old, 'calories')[0].id).toBe(4);
    expect(sortItems(old, 'price')[0].id).toBe(2);
    expect(sortItems(old, 'updated')[0].id).toBe(4);
    expect(names(sortItems(old, 'name-asc')).slice(0, 2)).toEqual(['Oats', 'Rice']);
  });

  it('sorts an unknown key as name A-Z', () => {
    expect(names(sortItems(FRUIT, 'nope'))).toEqual(['Apple', 'banana', 'Cherry']);
    expect(names(sortItems(FRUIT))).toEqual(['Apple', 'banana', 'Cherry']);
  });

  it('returns [] for non-array input', () => {
    expect(sortItems(null, 'name-asc')).toEqual([]);
    expect(sortItems(undefined, 'price')).toEqual([]);
    expect(sortItems({ length: 1 }, 'price')).toEqual([]);
  });

  it('does not change the input array', () => {
    const input = [...FRUIT];
    const before = names(input);
    for (const { key } of ITEM_SORTS) {
      const out = sortItems(input, key);
      expect(out).not.toBe(input);
    }
    expect(names(input)).toEqual(before);
  });
});
