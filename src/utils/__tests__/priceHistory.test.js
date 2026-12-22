import { describe, it, expect } from 'vitest';
import { summarizePrices } from '../priceHistory.js';

const entry = (store, price, date = '2026-12-22') => ({ store, price, date });

describe('summarizePrices', () => {
  it('is empty for a missing, malformed or empty history', () => {
    for (const bad of [undefined, null, 'x', 5, {}, []]) {
      expect(summarizePrices(bad)).toEqual({ lastByStore: [], cheapest: null });
    }
  });

  it('gives the last entry of each store, sorted by name with no store last', () => {
    const { lastByStore } = summarizePrices([
      entry('', 1), entry('Walmart', 3.29), entry('Kroger', 3.49), entry('Aldi', 4), entry('Kroger', 3.59),
    ]);
    expect(lastByStore).toEqual([entry('Aldi', 4), entry('Kroger', 3.59), entry('Walmart', 3.29), entry('', 1)]);
  });

  it('finds the cheapest price ever, not only among the last ones', () => {
    const history = [entry('Kroger', 2, '2026-01-01'), entry('Kroger', 3), entry('Walmart', 2.5)];
    expect(summarizePrices(history).cheapest).toEqual(history[0]);
  });

  it('gives a tie to the earliest date, and to a real date over a blank one', () => {
    const early = entry('Walmart', 2, '2026-01-01');
    const late = entry('Kroger', 2, '2026-02-01');
    const undated = entry('Aldi', 2, '');
    for (const history of [[early, late, undated], [undated, late, early], [late, undated, early]]) {
      expect(summarizePrices(history).cheapest).toEqual(early);
    }
  });

  it('skips non-object entries and non-finite prices, and counts 0', () => {
    const history = [null, 'x', 7, {}, entry('A', null), entry('A', '1'), entry('A', NaN), entry('B', 0)];
    expect(summarizePrices(history)).toEqual({ lastByStore: [entry('B', 0)], cheapest: entry('B', 0) });
  });

  it('reads a store or date that is not text as blank', () => {
    expect(summarizePrices([{ store: { a: 1 }, price: 2, date: 5 }]).lastByStore).toEqual([entry('', 2, '')]);
  });
});
