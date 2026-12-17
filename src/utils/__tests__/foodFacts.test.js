import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isPlausibleBarcode, parseServingSize, toIngredient, lookupBarcode, FIELDS } from '../foodFacts.js';

describe('isPlausibleBarcode', () => {
  it('accepts 8 to 14 digits', () => {
    expect(isPlausibleBarcode('12345678')).toBe(true);
    expect(isPlausibleBarcode('0123456789012')).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isPlausibleBarcode('1234567')).toBe(false);
    expect(isPlausibleBarcode('123456789012345')).toBe(false);
    expect(isPlausibleBarcode('abc')).toBe(false);
    expect(isPlausibleBarcode('')).toBe(false);
    expect(isPlausibleBarcode(null)).toBe(false);
  });
});

describe('parseServingSize', () => {
  it('reads a plain gram size', () => {
    expect(parseServingSize('55 g')).toEqual({ quantity: 55, unit: 'g' });
  });

  it('reads the leading unit of a compound size', () => {
    expect(parseServingSize('1 cup (240ml)')).toEqual({ quantity: 1, unit: 'cup' });
  });

  it('normalizes kilograms to grams', () => {
    expect(parseServingSize('0.5 kg')).toEqual({ quantity: 500, unit: 'g' });
  });

  it('normalizes milligrams to grams', () => {
    expect(parseServingSize('500 mg')).toEqual({ quantity: 0.5, unit: 'g' });
  });

  it('returns nulls when nothing parses', () => {
    expect(parseServingSize('one scoop')).toEqual({ quantity: null, unit: null });
    expect(parseServingSize('')).toEqual({ quantity: null, unit: null });
    expect(parseServingSize(null)).toEqual({ quantity: null, unit: null });
  });
});

describe('toIngredient', () => {
  it('prefers per-serving values when the product has them', () => {
    const result = toIngredient({
      product_name: 'Greek Yogurt', brands: 'Chobani, Inc', code: '123', serving_size: '170 g',
      nutriments: {
        'energy-kcal_serving': 120, proteins_serving: 16, carbohydrates_serving: 7, fat_serving: 0,
        'energy-kcal_100g': 71,
      },
    });
    expect(result.perServingSource).toBe('serving');
    expect(result.caloriesPerServing).toBe(120);
    expect(result.servingSizeQuantity).toBe(170);
    expect(result.servingSizeUnit).toBe('g');
  });

  it('falls back to per-100g and says so', () => {
    const result = toIngredient({
      product_name: 'Oats', brands: 'Quaker', code: '456',
      nutriments: { 'energy-kcal_100g': 389, proteins_100g: 16.9, carbohydrates_100g: 66.3, fat_100g: 6.9 },
    });
    expect(result.perServingSource).toBe('100g');
    expect(result.servingSizeQuantity).toBe(100);
    expect(result.caloriesPerServing).toBe(389);
  });

  it('keeps only the first brand', () => {
    expect(toIngredient({ product_name: 'X', brands: 'Alpha, Beta', nutriments: {} }).brand).toBe('Alpha');
  });

  it('returns nulls rather than NaN for missing nutriments', () => {
    const result = toIngredient({ product_name: 'Mystery', nutriments: {} });
    expect(result.caloriesPerServing).toBeNull();
    expect(result.proteinPerServing).toBeNull();
  });

  it('tolerates a completely empty product', () => {
    expect(() => toIngredient({})).not.toThrow();
    expect(toIngredient({}).name).toBe('');
  });
});

describe('toIngredient serving size', () => {
  const nutriments = { 'energy-kcal_serving': 100 };

  // nutritionParser.test.js expects the same results from a label.
  it.each([
    ['1/2 cup (60g)', 0.5, 'cup'],
    ['55g', 55, 'g'],
    ['2 tbsp (32 g)', 2, 'tbsp'],
    ['8 fl oz (240 ml)', 240, 'ml'],
    ['2 slices (56 g)', 56, 'g'],
    ['3 cookies', 3, 'serving'],
  ])('reads %j as %d %s', (text, quantity, unit) => {
    const result = toIngredient({ serving_size: text, serving_quantity: 999, nutriments });
    expect(result.servingSizeQuantity).toBe(quantity);
    expect(result.servingSizeUnit).toBe(unit);
  });

  it('falls back to serving_quantity when there is no serving size', () => {
    const result = toIngredient({ serving_quantity: 30, nutriments });
    expect(result.servingSizeQuantity).toBe(30);
    expect(result.servingSizeUnit).toBe('serving');
  });
});

describe('toIngredient density', () => {
  const perServing = { 'energy-kcal_serving': 120, proteins_serving: 8, carbohydrates_serving: 12, fat_serving: 5 };

  it('asks Open Food Facts for serving_quantity_unit', () => {
    expect(FIELDS.split(',')).toContain('serving_quantity_unit');
  });

  it('uses serving_quantity grams over a volume-only serving size', () => {
    const result = toIngredient({
      product_name: 'Milk', serving_size: '1 cup (240 ml)', serving_quantity: 228,
      serving_quantity_unit: 'g', nutriments: perServing,
    });
    expect(result.density).toBe(0.95);
  });

  it('reads the density from the serving size string first, rounded to 4 decimals', () => {
    const result = toIngredient({ product_name: 'Yogurt', serving_size: '1 cup (240g)', nutriments: perServing });
    expect(result.density).toBe(1.0144);
  });

  it('is null for a weight-only serving size', () => {
    expect(toIngredient({ product_name: 'Oats', serving_size: '40 g', serving_quantity: 40, serving_quantity_unit: 'g', nutriments: perServing }).density).toBeNull();
  });

  it('is null when serving_quantity is not in grams', () => {
    expect(toIngredient({ product_name: 'Juice', serving_size: '1 cup (240 ml)', serving_quantity: 240, serving_quantity_unit: 'ml', nutriments: perServing }).density).toBeNull();
  });

  it('is null when the fallback is implausible', () => {
    expect(toIngredient({ product_name: 'Odd', serving_size: '1 tsp', serving_quantity: 500, serving_quantity_unit: 'g', nutriments: perServing }).density).toBeNull();
  });

  it('is null for an empty product', () => {
    expect(toIngredient({}).density).toBeNull();
  });

  it('leaves the other fields as they were', () => {
    const result = toIngredient({
      product_name: 'Greek Yogurt', brands: 'Chobani, Inc', code: '123', serving_size: '170 g',
      nutriments: { 'energy-kcal_serving': 120, proteins_serving: 16, carbohydrates_serving: 7, fat_serving: 0 },
    });
    expect(result).toEqual({
      name: 'Greek Yogurt', brand: 'Chobani', barcode: '123', servingSizeQuantity: 170, servingSizeUnit: 'g',
      caloriesPerServing: 120, proteinPerServing: 16, carbsPerServing: 7, fatPerServing: 0,
      perServingSource: 'serving', density: null,
    });
  });
});

describe('lookupBarcode time limit', () => {
  const MESSAGE = 'Open Food Facts did not answer within 10 seconds. Try again, or enter the values by hand.';
  const found = { status: 1, product: { product_name: 'Oats', nutriments: {} } };

  // Behaves like fetch against a server that never answers: only the signal ends it.
  const untilAborted = (signal) => new Promise((resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener('abort', () => reject(signal.reason));
  });
  const hungFetch = (url, { signal }) => untilAborted(signal);

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('gives up after 10 seconds by default, and not before', async () => {
    vi.stubGlobal('fetch', vi.fn(hungFetch));
    const settled = vi.fn();
    const lookup = lookupBarcode('9999999999999');
    lookup.then(settled, settled);

    await vi.advanceTimersByTimeAsync(9999);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await expect(lookup).rejects.toThrow(MESSAGE);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('names the time limit it was given', async () => {
    vi.stubGlobal('fetch', vi.fn(hungFetch));
    const rejection = expect(lookupBarcode('9999999999999', { timeoutMs: 3000 }))
      .rejects.toThrow('did not answer within 3 seconds.');
    await vi.advanceTimersByTimeAsync(3000);
    await rejection;
  });

  it('also gives up when the body never arrives', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url, { signal }) => ({
      ok: true, status: 200, json: () => untilAborted(signal),
    })));
    const rejection = expect(lookupBarcode('9999999999999')).rejects.toThrow(MESSAGE);
    await vi.advanceTimersByTimeAsync(10000);
    await rejection;
  });

  it('returns the ingredient and leaves no timer behind when answered in time', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => found })));
    await expect(lookupBarcode('9999999999999')).resolves.toMatchObject({ name: 'Oats' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the 404, error status and network failure results, with no timer behind', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
    await expect(lookupBarcode('9999999999999')).resolves.toBeNull();

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503 })));
    await expect(lookupBarcode('9999999999999')).rejects.toThrow('Open Food Facts returned 503.');

    const failure = new TypeError('Failed to fetch');
    vi.stubGlobal('fetch', vi.fn(async () => { throw failure; }));
    await expect(lookupBarcode('9999999999999')).rejects.toBe(failure);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('passes a caller abort through as an AbortError', async () => {
    vi.stubGlobal('fetch', vi.fn(hungFetch));
    const caller = new AbortController();
    const rejection = expect(lookupBarcode('9999999999999', { signal: caller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
    caller.abort();
    await rejection;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('honours a signal that was aborted before the call', async () => {
    vi.stubGlobal('fetch', vi.fn(hungFetch));
    const caller = new AbortController();
    caller.abort();
    await expect(lookupBarcode('9999999999999', { signal: caller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
  });
});
