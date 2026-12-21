import { describe, it, expect, beforeEach } from 'vitest';
import {
  KROGER_STORE_KEY, readKrogerStore, saveKrogerStore, clearKrogerStore, formatKrogerPrice,
} from '../krogerStore.js';

// Vitest runs in plain Node: install a Map-backed localStorage.
let store;
beforeEach(() => {
  store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
});

const DOWNTOWN = { locationId: '01400943', name: 'Kroger Downtown', address: '100 Main St' };

describe('readKrogerStore', () => {
  it('returns null when nothing is saved', () => {
    expect(readKrogerStore()).toBeNull();
  });

  it('round-trips a saved store', () => {
    saveKrogerStore(DOWNTOWN);
    expect(store.get(KROGER_STORE_KEY)).toBe(JSON.stringify(DOWNTOWN));
    expect(readKrogerStore()).toEqual(DOWNTOWN);
  });

  it('keeps only locationId, name and address', () => {
    saveKrogerStore({ ...DOWNTOWN, city: 'Cincinnati', chain: 'KROGER' });
    expect(JSON.parse(store.get(KROGER_STORE_KEY))).toEqual(DOWNTOWN);
    store.set(KROGER_STORE_KEY, JSON.stringify({ ...DOWNTOWN, extra: 1 }));
    expect(readKrogerStore()).toEqual(DOWNTOWN);
  });

  it.each([
    ['not json', 'not json'],
    ['an object of another shape', '{"foo":1}'],
    ['null', 'null'],
    ['an array', '[1,2]'],
    ['a string', '"01400943"'],
    ['a numeric locationId', '{"locationId":1400943,"name":"K","address":"A"}'],
    ['an empty locationId', '{"locationId":"","name":"K","address":"A"}'],
    ['a locationId with symbols', '{"locationId":"../x","name":"K","address":"A"}'],
    ['a locationId over 20 characters', `{"locationId":"${'1'.repeat(21)}","name":"K","address":"A"}`],
    ['a missing name', '{"locationId":"01400943","address":"A"}'],
    ['a missing address', '{"locationId":"01400943","name":"K"}'],
  ])('treats %s as no choice', (_label, raw) => {
    store.set(KROGER_STORE_KEY, raw);
    expect(readKrogerStore()).toBeNull();
  });

  it('returns null when storage throws', () => {
    globalThis.localStorage.getItem = () => { throw new Error('blocked'); };
    expect(readKrogerStore()).toBeNull();
  });
});

describe('saveKrogerStore and clearKrogerStore', () => {
  it('clears the saved store', () => {
    saveKrogerStore(DOWNTOWN);
    clearKrogerStore();
    expect(store.has(KROGER_STORE_KEY)).toBe(false);
    expect(readKrogerStore()).toBeNull();
  });

  it('does not throw when storage is blocked', () => {
    globalThis.localStorage.setItem = () => { throw new Error('blocked'); };
    globalThis.localStorage.removeItem = () => { throw new Error('blocked'); };
    expect(saveKrogerStore(DOWNTOWN)).toEqual(DOWNTOWN);
    expect(() => clearKrogerStore()).not.toThrow();
  });

  it('saves blank strings for a missing name or address', () => {
    saveKrogerStore({ locationId: '01400943' });
    expect(readKrogerStore()).toEqual({ locationId: '01400943', name: '', address: '' });
  });
});

describe('formatKrogerPrice', () => {
  it('shows the regular price', () => {
    expect(formatKrogerPrice({ found: true, regularPrice: 3.49, promoPrice: null }, 'Downtown'))
      .toBe('Kroger Downtown: $3.49');
  });

  it('adds the sale price when there is one', () => {
    expect(formatKrogerPrice({ found: true, regularPrice: 3.49, promoPrice: 2.99 }, 'Downtown'))
      .toBe('Kroger Downtown: $3.49 (sale $2.99)');
  });

  it('pads to two decimals', () => {
    expect(formatKrogerPrice({ found: true, regularPrice: 3, promoPrice: 2.5 }, 'Downtown'))
      .toBe('Kroger Downtown: $3.00 (sale $2.50)');
  });

  it('says not found', () => {
    expect(formatKrogerPrice({ found: false }, 'Downtown')).toBe('Not found at Downtown');
    expect(formatKrogerPrice(null, 'Downtown')).toBe('Not found at Downtown');
  });

  it('shows only the sale price when there is no regular price', () => {
    expect(formatKrogerPrice({ found: true, regularPrice: null, promoPrice: 2.99 }, 'Downtown'))
      .toBe('Kroger Downtown: $2.99 (sale)');
  });

  it('says no price is listed when both are missing', () => {
    expect(formatKrogerPrice({ found: true, regularPrice: null, promoPrice: null }, 'Downtown'))
      .toBe('No price listed at Downtown');
    expect(formatKrogerPrice({ found: true, regularPrice: '3.49' }, 'Downtown'))
      .toBe('No price listed at Downtown');
  });
});
