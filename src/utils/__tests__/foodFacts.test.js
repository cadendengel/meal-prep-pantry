import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isPlausibleBarcode, barcodeProblem, parseServingSize, toIngredient, lookupBarcode, FIELDS } from '../foodFacts.js';
import { lookupProduct } from '../api.js';

// lookupBarcode asks the server through api.js; the tests answer for it.
vi.mock('../api.js', () => ({ lookupProduct: vi.fn() }));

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

  it('gives a product with no nutriments no serving size and no source', () => {
    for (const product of [{ product_name: 'Mystery', nutriments: {} }, { product_name: 'Mystery' }, { nutriments: { 'energy-kcal_100g': 'x' } }]) {
      const result = toIngredient(product);
      expect(result.perServingSource).toBeNull();
      expect(result.servingSizeQuantity).toBeNull();
      expect(result.caloriesPerServing).toBeNull();
    }
    expect(toIngredient({ quantity: '1 L', nutriments: {} }).servingSizeUnit).toBe('ml');
  });

  it.each([{ fat_100g: 0 }, { fat_100g: '0' }, { 'energy-kcal_100g': 0, proteins_100g: 0 }, { proteins_100g: 3 }])(
    'still reads per 100 when a per-100 value is known, even a zero: %j',
    (nutriments) => {
      const result = toIngredient({ nutriments });
      expect(result.perServingSource).toBe('100g');
      expect(result.servingSizeQuantity).toBe(100);
    },
  );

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

describe('toIngredient per-100 unit', () => {
  const per100 = { 'energy-kcal_100g': 389 };
  const unitOf = (extra) => {
    const result = toIngredient({ nutriments: per100, ...extra });
    expect(result.servingSizeQuantity).toBe(100);
    return result.servingSizeUnit;
  };

  it('asks Open Food Facts for nutrition_data_per and keeps the other fields', () => {
    const fields = FIELDS.split(',');
    for (const field of ['nutrition_data_per', 'product_name', 'brands', 'serving_size', 'serving_quantity', 'quantity', 'nutriments', 'code', 'serving_quantity_unit']) {
      expect(fields).toContain(field);
    }
  });

  it.each(['1 L', '500 mL', '330ml', '75 cl', '1,5 l'])('gives ml for quantity %j', (quantity) => {
    expect(unitOf({ quantity })).toBe('ml');
  });

  it.each(['6x33cl', '4x250ml', '6 x 33 cl', '24X330ML', '6 x33cl', '4x1,5L'])('gives ml for multipack quantity %j', (quantity) => {
    expect(unitOf({ quantity })).toBe('ml');
  });

  it.each(['400 g bowl', 'Small 200 g', '220 g (2 roll)', 'Apple roll 1 kg', 'Box 12 x 30 g', '6x30g', 'Box2l'])('gives g for quantity %j', (quantity) => {
    expect(unitOf({ quantity })).toBe('g');
  });

  it.each([
    [{ serving_quantity_unit: 'ML', quantity: '400 g' }, 'ml'],
    [{ serving_quantity_unit: ' g ', quantity: '1 L' }, 'g'],
    [{ nutrition_data_per: '100ml', quantity: '6 x 250' }, 'ml'],
    [{ nutrition_data_per: ' 100ML ' }, 'ml'],
    [{ nutrition_data_per: '100g', quantity: '1 L' }, 'ml'],
    [{ nutrition_data_per: '100g', quantity: '400 g' }, 'g'],
    [{ serving_quantity_unit: 'xyz', quantity: '1 L' }, 'ml'],
    [{ serving_quantity_unit: 'g', nutrition_data_per: '100ml' }, 'g'],
  ])('decides the unit from %j before the quantity text', (extra, unit) => {
    expect(unitOf(extra)).toBe(unit);
  });

  it.each([undefined, null, '', 42, {}])('defaults to g without throwing when quantity is %j', (quantity) => {
    expect(() => toIngredient({ nutriments: per100, quantity })).not.toThrow();
    expect(unitOf({ quantity })).toBe('g');
  });

  it.each([null, 5, {}])('ignores a non-string serving_quantity_unit or nutrition_data_per %j', (value) => {
    expect(unitOf({ serving_quantity_unit: value, nutrition_data_per: value })).toBe('g');
  });

  it('defaults to g with no unit information at all', () => {
    const result = toIngredient({ nutriments: per100 });
    expect(result.servingSizeQuantity).toBe(100);
    expect(result.servingSizeUnit).toBe('g');
  });
});

describe('toIngredient per-serving size without a parseable serving_size', () => {
  const nutriments = { 'energy-kcal_serving': 100 };

  it.each([
    [{ serving_quantity: 40, serving_quantity_unit: 'g' }, 40, 'g'],
    [{ serving_quantity: 250, serving_quantity_unit: 'ml' }, 250, 'ml'],
    [{ serving_quantity: 250, serving_quantity_unit: ' ML ' }, 250, 'ml'],
    [{ serving_quantity: '40', serving_quantity_unit: 'g' }, 40, 'g'],
    [{ serving_quantity: 30 }, 30, 'serving'],
    [{ serving_quantity: 30, serving_quantity_unit: 'xyz' }, 30, 'serving'],
    [{ serving_quantity: 30, serving_quantity_unit: 'slice' }, 30, 'serving'],
    [{ serving_quantity: 30, serving_quantity_unit: 7 }, 30, 'serving'],
    [{ serving_size: 'one bar', serving_quantity: 45, serving_quantity_unit: 'g' }, 45, 'g'],
  ])('reads %j as %d %s', (extra, quantity, unit) => {
    const result = toIngredient({ nutriments, ...extra });
    expect(result.servingSizeQuantity).toBe(quantity);
    expect(result.servingSizeUnit).toBe(unit);
  });

  it.each([{}, { serving_quantity: 0 }, { serving_quantity: null }, { serving_quantity: 'abc' }, { serving_quantity: -5, serving_quantity_unit: 'g' }])(
    'has no quantity for %j',
    (extra) => {
      expect(toIngredient({ nutriments, ...extra }).servingSizeQuantity).toBeNull();
    },
  );

  it('keeps the parsed serving_size over serving_quantity_unit', () => {
    const result = toIngredient({ serving_size: '3 cookies', serving_quantity: 999, serving_quantity_unit: 'g', nutriments });
    expect(result.servingSizeQuantity).toBe(3);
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
  const MESSAGE = 'The product lookup did not answer within 20 seconds. Try again, or enter the values by hand.';
  const found = { gtin: '09999999999994', product: { name: 'Oats' }, source: 'openfoodfacts', reason: null };

  // Behaves like a request to a server that never answers: only the signal ends it.
  const untilAborted = (signal) => new Promise((resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener('abort', () => reject(signal.reason));
  });
  const hungLookup = (gtin, { signal }) => untilAborted(signal);

  beforeEach(() => {
    vi.useFakeTimers();
    lookupProduct.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives up after 20 seconds by default, and not before', async () => {
    lookupProduct.mockImplementation(hungLookup);
    const settled = vi.fn();
    const lookup = lookupBarcode('9999999999994');
    lookup.then(settled, settled);

    await vi.advanceTimersByTimeAsync(19999);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await expect(lookup).rejects.toThrow(MESSAGE);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('names the time limit it was given', async () => {
    lookupProduct.mockImplementation(hungLookup);
    const rejection = expect(lookupBarcode('9999999999994', { timeoutMs: 3000 }))
      .rejects.toThrow('did not answer within 3 seconds.');
    await vi.advanceTimersByTimeAsync(3000);
    await rejection;
  });

  it('returns the product and leaves no timer behind when answered in time', async () => {
    lookupProduct.mockResolvedValue(found);
    await expect(lookupBarcode('9999999999994')).resolves.toMatchObject({ name: 'Oats' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('passes a server error through, with no timer behind', async () => {
    const failure = new Error('Internal server error');
    lookupProduct.mockRejectedValue(failure);
    await expect(lookupBarcode('9999999999994')).rejects.toBe(failure);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('passes a caller abort through as an AbortError', async () => {
    lookupProduct.mockImplementation(hungLookup);
    const caller = new AbortController();
    const rejection = expect(lookupBarcode('9999999999994', { signal: caller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
    caller.abort();
    await rejection;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('honours a signal that was aborted before the call', async () => {
    lookupProduct.mockImplementation(hungLookup);
    const caller = new AbortController();
    caller.abort();
    await expect(lookupBarcode('9999999999994', { signal: caller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('lookupBarcode answers', () => {
  beforeEach(() => {
    lookupProduct.mockReset();
  });

  it('says the databases could not be reached when the reason is unavailable', async () => {
    lookupProduct.mockResolvedValue({ gtin: '09999999999994', product: null, source: null, reason: 'unavailable' });
    await expect(lookupBarcode('9999999999994'))
      .rejects.toThrow('The product databases could not be reached. Try again, or enter the values by hand.');
  });

  it('returns null when no source has the product', async () => {
    lookupProduct.mockResolvedValue({ gtin: '09999999999994', product: null, source: null, reason: 'not_found' });
    await expect(lookupBarcode('9999999999994')).resolves.toBeNull();
  });

  it('returns the product with its source label', async () => {
    const product = {
      name: 'Oats', brand: 'Stubbco', caloriesPerServing: 150, perServingSource: 'serving',
      source: 'openfoodfacts', sourceLabel: 'Open Food Facts', imageUrl: '', hasNutrition: true,
    };
    lookupProduct.mockResolvedValue({ gtin: '09999999999994', product, source: 'openfoodfacts', reason: null });
    await expect(lookupBarcode('9999999999994')).resolves.toEqual({ ...product, barcode: '09999999999994' });
  });
});

describe('barcodeProblem', () => {
  it('accepts valid 8, 12, 13 and 14 digit codes', () => {
    expect(barcodeProblem('96385074')).toBeNull();
    expect(barcodeProblem('036000291452')).toBeNull();
    expect(barcodeProblem(' 9999999999994 ')).toBeNull();
    expect(barcodeProblem('10036000291459')).toBeNull();
  });

  it('keeps the 8 to 14 digits message for other lengths and non-digits', () => {
    expect(barcodeProblem('123')).toMatch(/8 to 14 digits/);
    expect(barcodeProblem('123456789012345')).toMatch(/8 to 14 digits/);
    expect(barcodeProblem('')).toMatch(/8 to 14 digits/);
    expect(barcodeProblem(null)).toMatch(/8 to 14 digits/);
  });

  it('names the valid lengths for 9 to 11 digits', () => {
    expect(barcodeProblem('1234567890')).toBe('Enter a barcode of 8, 12, 13 or 14 digits.');
    expect(barcodeProblem('123456789')).toBe('Enter a barcode of 8, 12, 13 or 14 digits.');
    expect(barcodeProblem('12345678901')).toBe('Enter a barcode of 8, 12, 13 or 14 digits.');
  });

  it('reports a wrong check digit with the trimmed code', () => {
    expect(barcodeProblem(' 9999999999993 '))
      .toBe('The check digit of 9999999999993 is wrong. Check the number on the package and try again.');
  });
});

describe('lookupBarcode GTIN handling', () => {
  const notFound = { product: null, source: null, reason: 'not_found' };

  beforeEach(() => {
    lookupProduct.mockReset();
  });

  it('rejects a wrong check digit without a request', async () => {
    await expect(lookupBarcode('9999999999993'))
      .rejects.toThrow('The check digit of 9999999999993 is wrong. Check the number on the package and try again.');
    expect(lookupProduct).not.toHaveBeenCalled();
  });

  it('asks the server for the GTIN-14 of 12, 13 and 14 digit codes', async () => {
    lookupProduct.mockResolvedValue(notFound);
    await lookupBarcode('036000291452');
    await lookupBarcode('0036000291452');
    await lookupBarcode('10036000291459');
    expect(lookupProduct.mock.calls.map(([gtin]) => gtin))
      .toEqual(['00036000291452', '00036000291452', '10036000291459']);
  });

  it('returns the GTIN-14 of the code it was given, whatever product.barcode says', async () => {
    lookupProduct.mockResolvedValue({ product: { name: 'Oats', barcode: '1234' }, source: 'openfoodfacts', reason: null });
    await expect(lookupBarcode('9999999999994')).resolves.toMatchObject({ barcode: '09999999999994' });
  });

  it('names a nameless product after the code it was given', async () => {
    lookupProduct.mockResolvedValue({ product: { name: '' }, source: 'openfoodfacts', reason: null });
    await expect(lookupBarcode(' 036000291452 ')).resolves.toMatchObject({ name: 'Barcode 036000291452' });
  });
});
