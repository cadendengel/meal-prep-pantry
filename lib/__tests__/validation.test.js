import { describe, it, expect } from 'vitest';
import {
  isSafeHttpUrl,
  findInvalidIngredientUrl,
  validateMealPayload,
  buildMealFields,
  validateIngredientPayload,
  buildIngredientFields,
  findInvalidIngredientDensity,
  validateUserName,
  trimUserName,
  USER_NAME_MAX_LENGTH,
} from '../validation.js';

describe('isSafeHttpUrl', () => {
  it('accepts http and https URLs with a host', () => {
    expect(isSafeHttpUrl('https://heb.com/p/1')).toBe(true);
    expect(isSafeHttpUrl('http://localhost:3000/x')).toBe(true);
  });

  it('rejects the schemes that parse but are not links', () => {
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeHttpUrl('vbscript:msgbox(1)')).toBe(false);
    expect(isSafeHttpUrl('file:///etc/passwd')).toBe(false);
  });

  it('rejects malformed input', () => {
    expect(isSafeHttpUrl('https:')).toBe(false);
    expect(isSafeHttpUrl('nonsense')).toBe(false);
    expect(isSafeHttpUrl('')).toBe(false);
    expect(isSafeHttpUrl(null)).toBe(false);
  });
});

describe('findInvalidIngredientUrl', () => {
  it('passes a list with no URLs', () => {
    expect(findInvalidIngredientUrl([{ name: 'salt' }])).toBeNull();
  });

  it('passes a list with valid URLs', () => {
    expect(findInvalidIngredientUrl([{ name: 'rice', productUrl: 'https://heb.com/x' }])).toBeNull();
  });

  it('ignores a blank URL', () => {
    expect(findInvalidIngredientUrl([{ name: 'rice', productUrl: '   ' }])).toBeNull();
  });

  it('names the offending ingredient', () => {
    const message = findInvalidIngredientUrl([
      { name: 'rice', productUrl: 'https://heb.com/x' },
      { name: 'chicken', productUrl: 'javascript:alert(1)' },
    ]);
    expect(message).toBe('Invalid URL for ingredient: chicken');
  });

  it('handles an unnamed ingredient', () => {
    expect(findInvalidIngredientUrl([{ productUrl: 'javascript:alert(1)' }]))
      .toBe('Invalid URL for ingredient: unnamed');
  });

  it('tolerates a non-array value', () => {
    expect(findInvalidIngredientUrl(undefined)).toBeNull();
    expect(findInvalidIngredientUrl(null)).toBeNull();
  });
});

describe('validateMealPayload', () => {
  const valid = { name: 'Chicken Bowl', servingsPerMeal: 4, ingredients: [] };

  it('accepts a valid payload', () => {
    expect(validateMealPayload(valid)).toBeNull();
  });

  it('rejects a missing body', () => {
    expect(validateMealPayload(null)).toBe('Meal data is required');
  });

  it('rejects a blank or missing name', () => {
    expect(validateMealPayload({ ...valid, name: '   ' })).toBe('Meal name is required');
    expect(validateMealPayload({ ...valid, name: undefined })).toBe('Meal name is required');
  });

  it('rejects a non-string name', () => {
    expect(validateMealPayload({ ...valid, name: 42 })).toBe('Meal name is required');
  });

  it('rejects servingsPerMeal that is zero, negative or missing', () => {
    const message = 'Servings per meal must be greater than 0';
    expect(validateMealPayload({ ...valid, servingsPerMeal: 0 })).toBe(message);
    expect(validateMealPayload({ ...valid, servingsPerMeal: -2 })).toBe(message);
    expect(validateMealPayload({ ...valid, servingsPerMeal: null })).toBe(message);
  });

  it('rejects an unsafe ingredient URL', () => {
    expect(validateMealPayload({
      ...valid,
      ingredients: [{ name: 'rice', productUrl: 'javascript:alert(1)' }],
    })).toBe('Invalid URL for ingredient: rice');
  });
});

describe('buildMealFields', () => {
  it('trims the name and applies defaults', () => {
    const fields = buildMealFields({ name: '  Bowl  ', servingsPerMeal: 2 });
    expect(fields.name).toBe('Bowl');
    expect(fields.notes).toBe('');
    expect(fields.servingSize).toBeNull();
    expect(fields.servingUnit).toBe('g');
    expect(fields.ingredients).toEqual([]);
    expect(typeof fields.updatedAt).toBe('string');
  });

  it('keeps a servingSize of 0 instead of nulling it', () => {
    expect(buildMealFields({ name: 'x', servingsPerMeal: 1, servingSize: 0 }).servingSize).toBe(0);
  });

  it('never carries client-supplied ownership fields', () => {
    const fields = buildMealFields({
      name: 'x',
      servingsPerMeal: 1,
      userId: 'someone-else',
      _id: 'forged',
      createdAt: '1999-01-01',
    });
    expect(fields).not.toHaveProperty('userId');
    expect(fields).not.toHaveProperty('_id');
    expect(fields).not.toHaveProperty('createdAt');
  });

  it('replaces a non-array ingredients value with an empty list', () => {
    expect(buildMealFields({ name: 'x', servingsPerMeal: 1, ingredients: 'bad' }).ingredients).toEqual([]);
  });

  it('stores servingSizeUsesDensity as true only for the value true', () => {
    const base = { name: 'x', servingsPerMeal: 1 };
    expect(buildMealFields({ ...base, servingSizeUsesDensity: true }).servingSizeUsesDensity).toBe(true);
    expect(buildMealFields({ ...base, servingSizeUsesDensity: 'yes' }).servingSizeUsesDensity).toBe(false);
    expect(buildMealFields({ ...base, servingSizeUsesDensity: 1 }).servingSizeUsesDensity).toBe(false);
    expect(buildMealFields(base).servingSizeUsesDensity).toBe(false);
  });
});

describe('ingredient density', () => {
  it('rejects a density that is not a number greater than 0', () => {
    for (const density of [-1, 0, 'abc', NaN, Infinity]) {
      expect(validateIngredientPayload({ name: 'x', density })).toBe('density must be a number greater than 0');
    }
  });

  it('accepts a missing, null or blank density', () => {
    expect(validateIngredientPayload({ name: 'x' })).toBeNull();
    expect(validateIngredientPayload({ name: 'x', density: null })).toBeNull();
    expect(validateIngredientPayload({ name: 'x', density: '' })).toBeNull();
  });

  it('accepts a positive number or numeric string', () => {
    expect(validateIngredientPayload({ name: 'x', density: 1.03 })).toBeNull();
    expect(validateIngredientPayload({ name: 'x', density: '0.95' })).toBeNull();
  });

  it('stores density as a number or null', () => {
    expect(buildIngredientFields({ name: 'x', density: '0.95' }).density).toBe(0.95);
    expect(buildIngredientFields({ name: 'x', density: 1.03 }).density).toBe(1.03);
    expect(buildIngredientFields({ name: 'x' }).density).toBeNull();
    expect(buildIngredientFields({ name: 'x', density: '' }).density).toBeNull();
    expect(buildIngredientFields({ name: 'x', density: null }).density).toBeNull();
  });
});

describe('meal ingredient density', () => {
  const meal = (ingredients) => ({ name: 'Porridge', servingsPerMeal: 2, ingredients });

  it('refuses a meal whose ingredient has an invalid density', () => {
    expect(validateMealPayload(meal([{ name: 'Milk', density: 0 }]))).toBe('Invalid density for ingredient: Milk');
    expect(validateMealPayload(meal([{ name: 'Oats', density: 0.4 }, { name: 'Milk', density: 'abc' }]))).toBe('Invalid density for ingredient: Milk');
    expect(validateMealPayload(meal([{ density: -1 }]))).toBe('Invalid density for ingredient: unnamed');
  });

  it('still accepts meals whose ingredients have no density', () => {
    expect(validateMealPayload(meal([{ name: 'Milk', quantity: 1, unit: 'cup' }, { name: 'Oats' }]))).toBeNull();
    expect(validateMealPayload(meal([{ name: 'Milk', density: null }, { name: 'Oats', density: '' }]))).toBeNull();
    expect(validateMealPayload(meal([{ name: 'Milk', density: 1.03 }]))).toBeNull();
    expect(validateMealPayload({ name: 'Porridge', servingsPerMeal: 2 })).toBeNull();
  });

  it('reports a bad URL before a bad density', () => {
    expect(validateMealPayload(meal([{ name: 'Milk', density: 0, productUrl: 'javascript:alert(1)' }])))
      .toBe('Invalid URL for ingredient: Milk');
  });

  it('ignores a list that is not an array', () => {
    expect(findInvalidIngredientDensity(undefined)).toBeNull();
  });
});

describe('validateUserName', () => {
  it('requires a name with something other than whitespace in it', () => {
    for (const name of ['   ', '\t\n', '', null, undefined, 123]) {
      expect(validateUserName(name)).toBe('Name is required');
    }
  });

  it('treats every Unicode whitespace character as blank, not only what trim() removes', () => {
    for (const name of ['\u0085', '\u0085\u0085\u0085', ' \u0085\t', '\u00a0\u3000\ufeff\u2028\u2029']) {
      expect(validateUserName(name)).toBe('Name is required');
    }
  });

  it('accepts ordinary names, with or without surrounding spaces', () => {
    expect(validateUserName('Ann')).toBeNull();
    expect(validateUserName('  Ann  ')).toBeNull();
  });

  it('allows 100 characters after trimming and no more', () => {
    expect(USER_NAME_MAX_LENGTH).toBe(100);
    expect(validateUserName('a'.repeat(100))).toBeNull();
    expect(validateUserName(`  ${'a'.repeat(100)}  `)).toBeNull();
    expect(validateUserName('a'.repeat(101))).toBe('Name must be 100 characters or fewer');
  });

  it('does not count Unicode whitespace that trim() leaves toward the limit', () => {
    expect(validateUserName(`${'a'.repeat(100)}\u0085`)).toBeNull();
    expect(validateUserName(`\u0085${'a'.repeat(100)}\u0085`)).toBeNull();
    expect(validateUserName(`\u0085${'a'.repeat(101)}\u0085`)).toBe('Name must be 100 characters or fewer');
  });
});

describe('trimUserName', () => {
  it('strips every Unicode whitespace character from both ends, inner spaces kept', () => {
    expect(trimUserName('  Pat  ')).toBe('Pat');
    expect(trimUserName('\u0085Pat\u0085')).toBe('Pat');
    expect(trimUserName('\u00a0\u3000\ufeff Ann Lee \u2028\u0085')).toBe('Ann Lee');
    expect(trimUserName('\u0085\u0085')).toBe('');
  });
});
