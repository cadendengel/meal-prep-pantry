import { describe, it, expect } from 'vitest';
import { appendPrice } from '../priceHistory.js';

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
