import { describe, it, expect } from 'vitest';
import { SEARCH_STORES, buildStoreSearchUrl, storeIdFromUrl, isSearchStoreId } from '../storeSearch.js';

describe('SEARCH_STORES', () => {
  it('covers the matrix stores with a site search, sorted by name, and leaves out Piggly Wiggly', () => {
    const names = SEARCH_STORES.map((s) => s.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    expect(names).toEqual(expect.arrayContaining([
      'Kroger', 'Ralphs', 'Fred Meyer', 'King Soopers', "Fry's", "Smith's", 'QFC', 'Harris Teeter',
      'Dillons', "Mariano's", 'Walmart', 'Target', 'H-E-B', 'Costco', "Sam's Club", 'Amazon',
      'Whole Foods', 'Safeway', 'Vons', 'Albertsons', 'Aldi', 'Publix', "Trader Joe's", 'Sprouts',
      'Wegmans', 'Meijer',
    ]));
    expect(SEARCH_STORES).toHaveLength(26);
    expect(names).not.toContain('Piggly Wiggly');
    expect(new Set(SEARCH_STORES.map((s) => s.id)).size).toBe(26);
  });

  it.each(SEARCH_STORES.map((s) => [s.id]))('%s builds an https URL containing the encoded query', (id) => {
    const url = buildStoreSearchUrl(id, { name: 'Tom & Jerry #1' }, 'name');
    expect(url.startsWith('https://')).toBe(true);
    expect(url).toContain('Tom%20%26%20Jerry%20%231');
    expect(url).not.toContain('{q}');
    expect(() => new URL(url)).not.toThrow();
  });
});

describe('buildStoreSearchUrl', () => {
  it('name mode joins brand and name with a space', () => {
    expect(buildStoreSearchUrl('walmart', { brand: 'Kroger', name: 'Large Eggs' }, 'name'))
      .toBe('https://www.walmart.com/search?q=Kroger%20Large%20Eggs');
  });

  it('name mode leaves out a blank or missing brand and trims', () => {
    expect(buildStoreSearchUrl('walmart', { brand: '  ', name: ' Large Eggs ' }, 'name'))
      .toBe('https://www.walmart.com/search?q=Large%20Eggs');
    expect(buildStoreSearchUrl('walmart', { name: 'Large Eggs' })).toBe('https://www.walmart.com/search?q=Large%20Eggs');
    expect(buildStoreSearchUrl('walmart', { brand: null, name: 'Eggs', barcode: undefined })).toBe('https://www.walmart.com/search?q=Eggs');
  });

  it('barcode mode uses the digits of a valid code', () => {
    expect(buildStoreSearchUrl('target', { barcode: ' 0001111060903 ', name: 'Eggs' }, 'barcode'))
      .toBe('https://www.target.com/s?searchTerm=0001111060903');
  });

  it('barcode mode gives null for an invalid or missing code', () => {
    expect(buildStoreSearchUrl('target', { barcode: '12ab', name: 'Eggs' }, 'barcode')).toBeNull();
    expect(buildStoreSearchUrl('target', { barcode: '1234567', name: 'Eggs' }, 'barcode')).toBeNull();
    expect(buildStoreSearchUrl('target', { name: 'Eggs' }, 'barcode')).toBeNull();
    expect(buildStoreSearchUrl('target', { barcode: 1234567890123 }, 'barcode')).toBeNull();
  });

  it('gives null for an unknown store, an empty query or an unknown mode', () => {
    expect(buildStoreSearchUrl('nope', { name: 'Eggs' }, 'name')).toBeNull();
    expect(buildStoreSearchUrl(undefined, { name: 'Eggs' }, 'name')).toBeNull();
    expect(buildStoreSearchUrl('toString', { name: 'Eggs' }, 'name')).toBeNull();
    expect(buildStoreSearchUrl('kroger', { name: '', brand: '' }, 'name')).toBeNull();
    expect(buildStoreSearchUrl('kroger', {}, 'name')).toBeNull();
    expect(buildStoreSearchUrl('kroger', null, 'name')).toBeNull();
    expect(buildStoreSearchUrl('kroger', { name: 'Eggs' }, 'other')).toBeNull();
  });

  it("encodes '&', '#' and spaces so the query stays one parameter", () => {
    const url = new URL(buildStoreSearchUrl('trader-joes', { brand: 'A&B', name: 'Mac #2' }, 'name'));
    expect(url.searchParams.get('q')).toBe('A&B Mac #2');
    expect(url.searchParams.get('global')).toBe('yes');
    expect(url.hash).toBe('');
  });
});

describe('storeIdFromUrl', () => {
  it('maps a Product URL to its search store, ignoring punctuation in names', () => {
    expect(storeIdFromUrl('https://www.heb.com/product/1')).toBe('heb');
    expect(storeIdFromUrl('https://www.samsclub.com/p/1')).toBe('sams-club');
    expect(storeIdFromUrl('https://www.traderjoes.com/x')).toBe('trader-joes');
    expect(storeIdFromUrl('https://www.frysfood.com/x')).toBe('frys');
    expect(storeIdFromUrl('https://www.aldi.us/x')).toBe('aldi');
  });

  it('gives null for marketplaces, unknown hosts and old or missing values', () => {
    expect(storeIdFromUrl('https://www.instacart.com/x')).toBeNull();
    expect(storeIdFromUrl('https://www.pigglywiggly.com/x')).toBeNull();
    expect(storeIdFromUrl('https://example.com/x')).toBeNull();
    expect(storeIdFromUrl('')).toBeNull();
    expect(storeIdFromUrl(undefined)).toBeNull();
    expect(storeIdFromUrl(42)).toBeNull();
  });
});

describe('isSearchStoreId', () => {
  it('accepts only known ids', () => {
    expect(isSearchStoreId('costco')).toBe(true);
    expect(isSearchStoreId('Costco')).toBe(false);
    expect(isSearchStoreId(null)).toBe(false);
  });
});
