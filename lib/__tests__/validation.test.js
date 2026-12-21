import { describe, it, expect } from 'vitest';
import {
  findInvalidIngredientUrl,
  validateMealPayload,
  buildMealFields,
  validateIngredientPayload,
  buildIngredientFields,
  findInvalidIngredientDensity,
  validateUserName,
  trimUserName,
  USER_NAME_MAX_LENGTH,
  buildMealIngredient,
  validateGtinQuery,
  validateZipQuery,
  validateKrogerPriceQuery,
  MEAL_UNITS,
  validateTargets,
  buildTargets,
  INGREDIENT_NUMBER_FIELDS,
  PANTRY_NUMBER_FIELDS,
} from '../validation.js';
import {
  MEAL_NAME_MAX_LENGTH,
  MEAL_NOTES_MAX_LENGTH,
  INGREDIENT_NAME_MAX_LENGTH,
  INGREDIENT_BRAND_MAX_LENGTH,
  INGREDIENT_BARCODE_MAX_LENGTH,
  INGREDIENT_PACKAGE_SIZE_MAX_LENGTH,
  PRODUCT_URL_MAX_LENGTH,
  STORE_MAX_LENGTH,
  INGREDIENT_NOTES_MAX_LENGTH,
  INGREDIENT_SERVING_SIZE_TEXT_MAX_LENGTH,
  INGREDIENT_ID_MAX_LENGTH,
  MEAL_MAX_INGREDIENTS,
} from '../fieldLimits.js';
import { listUnits } from '../../src/utils/units.js';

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

describe('pantry ingredient unit', () => {
  it('rejects a unit that meals do not accept, naming the field', () => {
    for (const servingSizeUnit of ['bucket', 'G', ' ', 5, {}, true, ['g']]) {
      expect(validateIngredientPayload({ name: 'x', servingSizeUnit }))
        .toBe(`servingSizeUnit must be one of: ${MEAL_UNITS.join(', ')}`);
    }
  });

  it('accepts and stores every meal unit', () => {
    for (const servingSizeUnit of MEAL_UNITS) {
      expect(validateIngredientPayload({ name: 'x', servingSizeUnit })).toBeNull();
      expect(buildIngredientFields({ name: 'x', servingSizeUnit }).servingSizeUnit).toBe(servingSizeUnit);
    }
  });

  it('accepts a missing, null or blank unit and stores it as serving', () => {
    for (const servingSizeUnit of [undefined, null, '']) {
      expect(validateIngredientPayload({ name: 'x', servingSizeUnit })).toBeNull();
      expect(buildIngredientFields({ name: 'x', servingSizeUnit }).servingSizeUnit).toBe('serving');
    }
  });

  it('never stores an unknown unit', () => {
    expect(buildIngredientFields({ name: 'x', servingSizeUnit: 'bucket' }).servingSizeUnit).toBe('serving');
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

  it('counts characters, not UTF-16 units, so astral characters count once', () => {
    expect(validateUserName(`\u{20BB7}${'a'.repeat(99)}`)).toBeNull();
    expect(validateUserName('\u{1F600}'.repeat(51))).toBeNull();
    expect(validateUserName('\u{1F600}'.repeat(100))).toBeNull();
    expect(validateUserName(`  ${'\u{1F600}'.repeat(100)}  `)).toBeNull();
    expect(validateUserName('\u{1F600}'.repeat(101))).toBe('Name must be 100 characters or fewer');
    expect(validateUserName(`\u{20BB7}${'a'.repeat(100)}`)).toBe('Name must be 100 characters or fewer');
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

describe('meal unit list', () => {
  it('matches the units the app offers', () => {
    expect(MEAL_UNITS).toEqual(listUnits());
  });
});

describe('meal servingsPerMeal', () => {
  const meal = (servingsPerMeal) => ({ name: 'Bowl', servingsPerMeal, ingredients: [] });
  const message = 'Servings per meal must be greater than 0';

  it('rejects anything that is not a finite number above 0', () => {
    for (const value of ['abc', NaN, Infinity, -Infinity, {}, [], [4], true, null, undefined, 0, -1, '0', '-2', '']) {
      expect(validateMealPayload(meal(value))).toBe(message);
    }
  });

  it('accepts numbers and numeric strings above 0', () => {
    for (const value of [4, 2.5, '4', '2.5']) {
      expect(validateMealPayload(meal(value))).toBeNull();
    }
  });

  it('stores servingsPerMeal as a number', () => {
    expect(buildMealFields(meal('4')).servingsPerMeal).toBe(4);
    expect(buildMealFields(meal(2.5)).servingsPerMeal).toBe(2.5);
  });
});

describe('meal notes', () => {
  const meal = (extra) => ({ name: 'Bowl', servingsPerMeal: 2, ...extra });

  it('accepts missing, null, blank or text notes', () => {
    expect(validateMealPayload(meal({}))).toBeNull();
    expect(validateMealPayload(meal({ notes: null }))).toBeNull();
    expect(validateMealPayload(meal({ notes: '' }))).toBeNull();
    expect(validateMealPayload(meal({ notes: 'Cook on Sunday' }))).toBeNull();
  });

  it('rejects notes that are not text', () => {
    for (const notes of [{ x: 1 }, 42, true, ['a']]) {
      expect(validateMealPayload(meal({ notes }))).toBe('Meal notes must be text');
    }
  });

  it('stores notes as sent or as an empty string', () => {
    expect(buildMealFields(meal({})).notes).toBe('');
    expect(buildMealFields(meal({ notes: null })).notes).toBe('');
    expect(buildMealFields(meal({ notes: '  keep spaces ' })).notes).toBe('  keep spaces ');
  });
});

describe('meal ingredient shape', () => {
  const meal = (ingredients) => ({ name: 'Bowl', servingsPerMeal: 2, ingredients });

  it('rejects an ingredient that is not a plain object', () => {
    for (const bad of [null, 'rice', 42, ['rice']]) {
      expect(validateMealPayload(meal([{ name: 'Oats' }, bad]))).toBe('Each ingredient must be an object');
    }
  });

  it('stores a missing or non-array ingredient list as empty', () => {
    expect(validateMealPayload({ name: 'Bowl', servingsPerMeal: 2 })).toBeNull();
    expect(buildMealFields({ name: 'Bowl', servingsPerMeal: 2 }).ingredients).toEqual([]);
    expect(buildMealFields(meal({ a: 1 })).ingredients).toEqual([]);
  });
});

describe('meal ingredient text fields', () => {
  const meal = (ingredient) => ({ name: 'Bowl', servingsPerMeal: 2, ingredients: [ingredient] });

  it('rejects a text field of another type, naming the field and ingredient', () => {
    for (const field of ['productUrl', 'store', 'barcode', 'notes']) {
      for (const value of [{ x: 1 }, 42, true, []]) {
        expect(validateMealPayload(meal({ name: ' Rice ', [field]: value })))
          .toBe(`${field} must be text for ingredient: Rice`);
      }
    }
    expect(validateMealPayload(meal({ name: 42 }))).toBe('name must be text for ingredient: unnamed');
    expect(validateMealPayload(meal({ name: '  ', notes: 5 }))).toBe('notes must be text for ingredient: unnamed');
  });

  it('accepts missing, null and string text fields, including a blank name', () => {
    expect(validateMealPayload(meal({}))).toBeNull();
    expect(validateMealPayload(meal({ name: null, productUrl: null, store: null, barcode: null, notes: null }))).toBeNull();
    expect(validateMealPayload(meal({ name: '', productUrl: '', store: '', barcode: '', notes: '' }))).toBeNull();
  });

  it('trims name, productUrl, store and barcode but not notes, and defaults to an empty string', () => {
    const built = buildMealIngredient({
      name: ' Rice ', productUrl: ' https://heb.com/x ', store: ' Costco ', barcode: ' 123 ', notes: ' rinse ',
    });
    expect(built).toMatchObject({
      name: 'Rice', productUrl: 'https://heb.com/x', store: 'Costco', barcode: '123', notes: ' rinse ',
    });
    expect(buildMealIngredient({ name: null })).toMatchObject({
      name: '', productUrl: '', store: '', barcode: '', notes: '',
    });
  });
});

describe('meal ingredient number fields', () => {
  const fields = [
    'servingSizeQuantity', 'servingsPerContainer', 'caloriesPerServing', 'proteinPerServing',
    'carbsPerServing', 'fatPerServing', 'servingsUsed', 'price',
  ];
  const meal = (ingredient) => ({ name: 'Bowl', servingsPerMeal: 2, ingredients: [ingredient] });

  it('rejects anything but a finite number of 0 or more', () => {
    for (const field of fields) {
      for (const value of ['lots', -1, '-1', NaN, Infinity, {}, [], [4], true]) {
        expect(validateMealPayload(meal({ name: 'Rice', [field]: value })))
          .toBe(`${field} must be a number of 0 or more for ingredient: Rice`);
      }
    }
    expect(validateMealPayload(meal({ price: 'x' }))).toBe('price must be a number of 0 or more for ingredient: unnamed');
  });

  it('accepts blank values, numbers and numeric strings of 0 or more', () => {
    for (const field of fields) {
      for (const value of [undefined, null, '', 0, 2.5, '200', '0']) {
        expect(validateMealPayload(meal({ name: 'Rice', [field]: value }))).toBeNull();
      }
    }
  });

  it('stores numbers as numbers and blanks as null', () => {
    const built = buildMealIngredient({ caloriesPerServing: '200', proteinPerServing: 5, price: '', servingsUsed: null });
    expect(built.caloriesPerServing).toBe(200);
    expect(built.proteinPerServing).toBe(5);
    expect(built.price).toBeNull();
    expect(built.servingsUsed).toBeNull();
    expect(built.fatPerServing).toBeNull();
  });

  it('keeps the density rule and stores density as a number or null', () => {
    expect(validateMealPayload(meal({ name: 'Milk', density: 0 }))).toBe('Invalid density for ingredient: Milk');
    expect(buildMealIngredient({ density: '1.03' }).density).toBe(1.03);
    expect(buildMealIngredient({}).density).toBeNull();
  });
});

describe('meal ingredient unit', () => {
  const meal = (ingredient) => ({ name: 'Bowl', servingsPerMeal: 2, ingredients: [ingredient] });

  it('accepts every listed unit and a blank unit', () => {
    for (const servingSizeUnit of [...MEAL_UNITS, undefined, null, '']) {
      expect(validateMealPayload(meal({ name: 'Rice', servingSizeUnit }))).toBeNull();
    }
  });

  it('rejects any other unit', () => {
    for (const servingSizeUnit of ['bucket', 'G', 5, {}, true]) {
      expect(validateMealPayload(meal({ name: 'Rice', servingSizeUnit }))).toBe('Invalid unit for ingredient: Rice');
    }
    expect(validateMealPayload(meal({ servingSizeUnit: 'bucket' }))).toBe('Invalid unit for ingredient: unnamed');
  });

  it('stores a listed unit as sent and a blank unit as serving', () => {
    expect(buildMealIngredient({ servingSizeUnit: 'cup' }).servingSizeUnit).toBe('cup');
    expect(buildMealIngredient({ servingSizeUnit: '' }).servingSizeUnit).toBe('serving');
    expect(buildMealIngredient({}).servingSizeUnit).toBe('serving');
  });
});

describe('meal ingredient ids and extra keys', () => {
  it('keeps a string id, stringifies a number id and generates one otherwise', () => {
    expect(buildMealIngredient({ id: 'seed-1' }).id).toBe('seed-1');
    expect(buildMealIngredient({ id: 1712345 }).id).toBe('1712345');
    for (const id of [undefined, null, '', {}, NaN, true]) {
      const built = buildMealIngredient({ id });
      expect(typeof built.id).toBe('string');
      expect(built.id.length).toBeGreaterThan(0);
    }
    expect(buildMealIngredient({}).id).not.toBe(buildMealIngredient({}).id);
  });

  it('keeps sourceIngredientId only when it is a non-empty string', () => {
    expect(buildMealIngredient({ sourceIngredientId: 'pantry-1' }).sourceIngredientId).toBe('pantry-1');
    for (const sourceIngredientId of [undefined, null, '', 5, {}]) {
      expect(buildMealIngredient({ sourceIngredientId })).not.toHaveProperty('sourceIngredientId');
    }
  });

  it('keeps the legacy servingSize label only when it is text', () => {
    expect(buildMealIngredient({ servingSize: '1 cup' }).servingSize).toBe('1 cup');
    for (const servingSize of [undefined, null, 5, {}]) {
      expect(buildMealIngredient({ servingSize })).not.toHaveProperty('servingSize');
    }
  });

  it('stores only the whitelisted keys', () => {
    const fields = buildMealFields({
      name: 'Bowl',
      servingsPerMeal: 2,
      ingredients: [{ name: ' Rice ', caloriesPerServing: '200', servingSizeUnit: 'g', extra: { a: 1 }, _id: 'x' }],
    });
    const [rice] = fields.ingredients;
    expect(Object.keys(rice).sort()).toEqual([
      'barcode', 'caloriesPerServing', 'carbsPerServing', 'density', 'fatPerServing', 'id', 'name', 'notes',
      'price', 'productUrl', 'proteinPerServing', 'servingSizeQuantity', 'servingSizeUnit',
      'servingsPerContainer', 'servingsUsed', 'store',
    ]);
    expect(rice).toMatchObject({ name: 'Rice', caloriesPerServing: 200, servingSizeUnit: 'g', price: null });
  });

  it('keeps every field of a pantry-built form ingredient', () => {
    const fromForm = {
      id: 'abc', sourceIngredientId: 'pantry-1', name: 'Milk', productUrl: 'https://heb.com/milk', store: 'H-E-B', barcode: '0123',
      servingSizeQuantity: 1, servingSizeUnit: 'cup', servingsPerContainer: 8, caloriesPerServing: 120,
      proteinPerServing: 8, carbsPerServing: 12, fatPerServing: 5, servingsUsed: 2, price: 3.5, notes: 'cold',
      density: 1.03,
    };
    expect(validateMealPayload({ name: 'Bowl', servingsPerMeal: 2, ingredients: [fromForm] })).toBeNull();
    expect(buildMealIngredient(fromForm)).toEqual(fromForm);
  });

  it('saves an old-shaped ingredient', () => {
    const old = { name: 'Oats', servingsUsed: '1.5', price: '', servingSize: '1 cup' };
    const payload = { name: 'Porridge', servingsPerMeal: 1, ingredients: [old] };
    expect(validateMealPayload(payload)).toBeNull();
    const [built] = buildMealFields(payload).ingredients;
    expect(typeof built.id).toBe('string');
    expect(built).toMatchObject({ density: null, servingsUsed: 1.5, price: null, servingSize: '1 cup' });
  });
});

describe('meal-level serving fields', () => {
  const base = { name: 'Bowl', servingsPerMeal: 2 };

  it('stores servingSize only as a finite number', () => {
    expect(buildMealFields({ ...base, servingSize: 350 }).servingSize).toBe(350);
    expect(buildMealFields({ ...base, servingSize: 0 }).servingSize).toBe(0);
    for (const servingSize of ['12', NaN, Infinity, {}, true, null, undefined]) {
      expect(buildMealFields({ ...base, servingSize }).servingSize).toBeNull();
    }
  });

  it('stores servingUnit only when it is a listed unit', () => {
    expect(buildMealFields({ ...base, servingUnit: 'cup' }).servingUnit).toBe('cup');
    for (const servingUnit of ['bucket', 5, {}, null, undefined, '']) {
      expect(buildMealFields({ ...base, servingUnit }).servingUnit).toBe('g');
    }
  });
});

describe('whitespace-only, boolean, array and object numbers (FAC-386)', () => {
  const WHITESPACE = ['  ', '\u0085', '\u00a0', ' \t\n', '\u3000'];
  const NON_NUMBERS = [true, false, [4], {}];
  const meal = (ingredient) => ({ name: 'Bowl', servingsPerMeal: 2, ingredients: [ingredient] });

  it('builds the pantry number fields from the meal ingredient fields without servingsUsed', () => {
    expect(PANTRY_NUMBER_FIELDS).toEqual(INGREDIENT_NUMBER_FIELDS.filter((field) => field !== 'servingsUsed'));
    expect(PANTRY_NUMBER_FIELDS).not.toContain('servingsUsed');
    expect(PANTRY_NUMBER_FIELDS).toHaveLength(INGREDIENT_NUMBER_FIELDS.length - 1);
  });

  it('rejects true, false, [4] and {} in every pantry number field with the field message', () => {
    for (const field of PANTRY_NUMBER_FIELDS) {
      for (const value of NON_NUMBERS) {
        expect(validateIngredientPayload({ name: 'X', [field]: value })).toBe(`${field} must be a number of 0 or more`);
      }
    }
  });

  it('rejects caloriesPerServing true (the card case) but keeps 200 and "200"', () => {
    expect(validateIngredientPayload({ name: 'X', caloriesPerServing: true }))
      .toBe('caloriesPerServing must be a number of 0 or more');
    expect(validateIngredientPayload({ name: 'X2', caloriesPerServing: 200 })).toBeNull();
    expect(validateIngredientPayload({ name: 'X3', caloriesPerServing: '200' })).toBeNull();
    expect(buildIngredientFields({ name: 'X3', caloriesPerServing: '200' }).caloriesPerServing).toBe(200);
  });

  it('accepts blank, whitespace-only and numeric values in every pantry number field', () => {
    for (const field of PANTRY_NUMBER_FIELDS) {
      for (const value of [undefined, null, '', ...WHITESPACE, 0, '200']) {
        expect(validateIngredientPayload({ name: 'X', [field]: value })).toBeNull();
      }
    }
  });

  it('stores a whitespace-only price as null (the card case), not 0', () => {
    expect(buildIngredientFields({ name: 'Y', price: '  ' }).price).toBeNull();
    expect(buildIngredientFields({ name: 'Y', price: '\u0085' }).price).toBeNull();
  });

  it('stores whitespace-only pantry numbers and density as null', () => {
    for (const value of WHITESPACE) {
      const built = buildIngredientFields({ name: 'Y', density: value, ...Object.fromEntries(PANTRY_NUMBER_FIELDS.map((f) => [f, value])) });
      for (const field of [...PANTRY_NUMBER_FIELDS, 'density']) {
        expect(built[field]).toBeNull();
      }
    }
  });

  it('never turns true, false, [4] or {} into a stored number', () => {
    for (const value of NON_NUMBERS) {
      expect(buildIngredientFields({ name: 'Y', price: value, density: value }).price).toBeNull();
      expect(buildIngredientFields({ name: 'Y', density: value }).density).toBeNull();
      expect(buildMealIngredient({ price: value, density: value })).toMatchObject({ price: null, density: null });
      expect(buildTargets({ calories: value })).toMatchObject({ calories: null });
    }
  });

  it('rejects a pantry density of true, [2], {} or a whitespace-padded zero, and accepts a whitespace-only one', () => {
    for (const density of [true, false, [2], {}, ' 0 ']) {
      expect(validateIngredientPayload({ name: 'Y', density })).toBe('density must be a number greater than 0');
    }
    for (const density of WHITESPACE) {
      expect(validateIngredientPayload({ name: 'Y', density })).toBeNull();
    }
    expect(validateIngredientPayload({ name: 'Y', density: '  ', fatPerServing: [4] }))
      .toBe('fatPerServing must be a number of 0 or more');
    expect(buildIngredientFields({ name: 'Y', density: '1.03' }).density).toBe(1.03);
  });

  it('rejects a meal ingredient density of true, [2] or {} and stores a whitespace-only one as null', () => {
    for (const density of [true, [2], {}]) {
      expect(validateMealPayload(meal({ name: 'Milk', density }))).toBe('Invalid density for ingredient: Milk');
    }
    for (const density of WHITESPACE) {
      expect(validateMealPayload(meal({ name: 'Milk', density }))).toBeNull();
      expect(buildMealIngredient({ density }).density).toBeNull();
    }
  });

  it('accepts and stores whitespace-only meal ingredient numbers as null', () => {
    for (const value of WHITESPACE) {
      for (const field of INGREDIENT_NUMBER_FIELDS) {
        expect(validateMealPayload(meal({ name: 'Rice', [field]: value }))).toBeNull();
        expect(buildMealIngredient({ [field]: value })[field]).toBeNull();
      }
    }
    const rice = buildMealIngredient({ name: 'Rice', price: '  ', caloriesPerServing: '200' });
    expect(rice.price).toBeNull();
    expect(rice.caloriesPerServing).toBe(200);
  });

  it('still rejects whitespace-only units and servingsPerMeal', () => {
    expect(validateIngredientPayload({ name: 'Y', servingSizeUnit: ' ' }))
      .toBe(`servingSizeUnit must be one of: ${MEAL_UNITS.join(', ')}`);
    expect(validateIngredientPayload({ name: 'Y', servingSizeUnit: '\u0085' }))
      .toBe(`servingSizeUnit must be one of: ${MEAL_UNITS.join(', ')}`);
    expect(validateMealPayload(meal({ name: 'Rice', servingSizeUnit: ' ' }))).toBe('Invalid unit for ingredient: Rice');
    expect(validateMealPayload({ name: 'Bowl', servingsPerMeal: '  ' })).toBe('Servings per meal must be greater than 0');
  });

  it('rejects true, false, [4] and {} in every target with the target message', () => {
    for (const field of ['calories', 'protein', 'carbs', 'fat']) {
      for (const value of NON_NUMBERS) {
        expect(validateTargets({ [field]: value })).toBe(`${field} target must be a number of 0 or more`);
      }
      expect(validateTargets({ [field]: -1 })).toBe(`${field} target must be a number of 0 or more`);
      expect(validateTargets({ [field]: 'lots' })).toBe(`${field} target must be a number of 0 or more`);
    }
  });

  it('accepts blank, whitespace-only and numeric targets and stores whitespace as null', () => {
    for (const value of [undefined, null, '', ...WHITESPACE, 0, '2000']) {
      expect(validateTargets({ calories: value, protein: value, carbs: value, fat: value })).toBeNull();
    }
    expect(buildTargets({ calories: '2000', protein: '  ' })).toEqual({ calories: 2000, protein: null, carbs: null, fat: null });
    for (const value of WHITESPACE) {
      expect(buildTargets({ calories: value, protein: value, carbs: value, fat: value }))
        .toEqual({ calories: null, protein: null, carbs: null, fat: null });
    }
  });
});

describe('field length and ingredient count limits (FAC-418)', () => {
  const meal = (extra) => ({ name: 'Bowl', servingsPerMeal: 2, ...extra });
  const withIngredients = (ingredients) => meal({ ingredients });

  it('exports the limits with the agreed values', () => {
    expect(MEAL_NAME_MAX_LENGTH).toBe(200);
    expect(MEAL_NOTES_MAX_LENGTH).toBe(5000);
    expect(INGREDIENT_NAME_MAX_LENGTH).toBe(200);
    expect(INGREDIENT_BRAND_MAX_LENGTH).toBe(200);
    expect(INGREDIENT_BARCODE_MAX_LENGTH).toBe(64);
    expect(PRODUCT_URL_MAX_LENGTH).toBe(2048);
    expect(INGREDIENT_NOTES_MAX_LENGTH).toBe(1000);
    expect(INGREDIENT_SERVING_SIZE_TEXT_MAX_LENGTH).toBe(200);
    expect(INGREDIENT_ID_MAX_LENGTH).toBe(100);
    expect(MEAL_MAX_INGREDIENTS).toBe(200);
  });

  describe('meal name', () => {
    it('accepts 200 characters and rejects 201', () => {
      expect(validateMealPayload(meal({ name: 'a'.repeat(200) }))).toBeNull();
      expect(validateMealPayload(meal({ name: 'a'.repeat(201) }))).toBe('Meal name must be 200 characters or fewer');
    });

    it('measures the name after trimming', () => {
      expect(validateMealPayload(meal({ name: `   ${'a'.repeat(200)}   ` }))).toBeNull();
      expect(validateMealPayload(meal({ name: ` ${'a'.repeat(201)} ` }))).toBe('Meal name must be 200 characters or fewer');
    });

    it('counts code points, so 200 astral characters (400 UTF-16 units) fit', () => {
      const astral = '\u{20BB7}';
      expect(astral.repeat(200)).toHaveLength(400);
      expect(validateMealPayload(meal({ name: astral.repeat(200) }))).toBeNull();
      expect(validateMealPayload(meal({ name: astral.repeat(201) }))).toBe('Meal name must be 200 characters or fewer');
    });

    it('rejects a 3,000,000-character name with a short message', () => {
      const message = validateMealPayload(meal({ name: 'a'.repeat(3_000_000) }));
      expect(message).toBe('Meal name must be 200 characters or fewer');
    });
  });

  describe('meal notes', () => {
    it('accepts 5000 characters and rejects 5001', () => {
      expect(validateMealPayload(meal({ notes: 'n'.repeat(5000) }))).toBeNull();
      expect(validateMealPayload(meal({ notes: 'n'.repeat(5001) }))).toBe('Meal notes must be 5000 characters or fewer');
    });

    it('measures notes as sent, spaces included', () => {
      expect(validateMealPayload(meal({ notes: ` ${'n'.repeat(4999)} ` })))
        .toBe('Meal notes must be 5000 characters or fewer');
    });

    it('still accepts missing, null and empty notes', () => {
      expect(validateMealPayload(meal({}))).toBeNull();
      expect(validateMealPayload(meal({ notes: null }))).toBeNull();
      expect(validateMealPayload(meal({ notes: '' }))).toBeNull();
    });
  });

  describe('meal ingredient count', () => {
    it('accepts 200 ingredients and rejects 201', () => {
      const ingredients = (count) => Array.from({ length: count }, () => ({ name: 'x' }));
      expect(validateMealPayload(withIngredients(ingredients(200)))).toBeNull();
      expect(validateMealPayload(withIngredients(ingredients(201)))).toBe('A meal can have at most 200 ingredients');
    });

    it('checks the count before any per-ingredient check', () => {
      expect(validateMealPayload(withIngredients(Array.from({ length: 201 }, () => null))))
        .toBe('A meal can have at most 200 ingredients');
    });
  });

  describe('meal ingredient fields', () => {
    const cases = [
      ['name', 200, 'n'],
      ['barcode', 64, '1'],
      ['notes', 1000, 'n'],
      ['servingSize', 200, 's'],
      ['id', 100, 'i'],
      ['sourceIngredientId', 100, 'p'],
    ];

    for (const [field, limit, char] of cases) {
      it(`accepts ${field} of ${limit} characters and rejects ${limit + 1}, naming the position`, () => {
        expect(validateMealPayload(withIngredients([{ name: 'Oats' }, { name: 'Milk', [field]: char.repeat(limit) }])))
          .toBeNull();
        expect(validateMealPayload(withIngredients([{ name: 'Oats' }, { name: 'Milk', [field]: char.repeat(limit + 1) }])))
          .toBe(`${field} must be ${limit} characters or fewer for ingredient 2`);
      });
    }

    it('accepts productUrl of 2048 characters and rejects 2049', () => {
      const url = (length) => `https://e.com/${'a'.repeat(length - 'https://e.com/'.length)}`;
      expect(url(2049)).toHaveLength(2049);
      expect(validateMealPayload(withIngredients([{ name: 'Oats' }, { name: 'Milk', productUrl: url(2048) }])))
        .toBeNull();
      expect(validateMealPayload(withIngredients([{ name: 'Oats' }, { name: 'Milk', productUrl: url(2049) }])))
        .toBe('productUrl must be 2048 characters or fewer for ingredient 2');
    });

    it('measures name, productUrl and barcode after trimming', () => {
      expect(validateMealPayload(withIngredients([{ name: `  ${'n'.repeat(200)}  `, barcode: ` ${'1'.repeat(64)} ` }])))
        .toBeNull();
    });

    it('names the ingredient by position, never by its value', () => {
      const name = 'n'.repeat(201);
      const message = validateMealPayload(withIngredients([{ name: 'a' }, { name: 'b' }, { name }]));
      expect(message).toBe('name must be 200 characters or fewer for ingredient 3');
    });

    it('still accepts a number id and missing servingSize, id and sourceIngredientId', () => {
      expect(validateMealPayload(withIngredients([{ name: 'Rice', id: 1712345 }]))).toBeNull();
      expect(validateMealPayload(withIngredients([{ name: 'Rice' }]))).toBeNull();
    });
  });

  describe('pantry ingredient', () => {
    it('accepts a name of 200 characters (with spaces around it) and rejects 201', () => {
      expect(validateIngredientPayload({ name: 'a'.repeat(200) })).toBeNull();
      expect(validateIngredientPayload({ name: ` ${'a'.repeat(200)} ` })).toBeNull();
      expect(validateIngredientPayload({ name: 'a'.repeat(201) })).toBe('Ingredient name must be 200 characters or fewer');
    });

    const cases = [
      ['brand', 200, 'b'],
      ['barcode', 64, '1'],
      ['notes', 1000, 'n'],
    ];
    for (const [field, limit, char] of cases) {
      it(`accepts ${field} of ${limit} characters and rejects ${limit + 1}`, () => {
        expect(validateIngredientPayload({ name: 'X', [field]: char.repeat(limit) })).toBeNull();
        expect(validateIngredientPayload({ name: 'X', [field]: char.repeat(limit + 1) }))
          .toBe(`${field} must be ${limit} characters or fewer`);
      });
    }

    it('accepts productUrl of 2048 characters and rejects 2049 before the URL safety check', () => {
      const url = (length) => `https://e.com/${'a'.repeat(length - 'https://e.com/'.length)}`;
      expect(validateIngredientPayload({ name: 'X', productUrl: url(2048) })).toBeNull();
      expect(validateIngredientPayload({ name: 'X', productUrl: url(2049) }))
        .toBe('productUrl must be 2048 characters or fewer');
      expect(validateIngredientPayload({ name: 'X', productUrl: 'j'.repeat(2049) }))
        .toBe('productUrl must be 2048 characters or fewer');
    });

    it('accepts every field exactly at its limit', () => {
      expect(validateIngredientPayload({
        name: 'a'.repeat(200),
        brand: 'b'.repeat(200),
        barcode: '1'.repeat(64),
        notes: 'n'.repeat(1000),
        productUrl: `https://e.com/${'a'.repeat(2048 - 14)}`,
      })).toBeNull();
    });

    it('accepts packageSize of 100 characters (after trimming) and rejects 101', () => {
      expect(INGREDIENT_PACKAGE_SIZE_MAX_LENGTH).toBe(100);
      expect(validateIngredientPayload({ name: 'X', packageSize: 'p'.repeat(100) })).toBeNull();
      expect(validateIngredientPayload({ name: 'X', packageSize: ` ${'p'.repeat(100)} ` })).toBeNull();
      expect(validateIngredientPayload({ name: 'X', packageSize: 'p'.repeat(101) }))
        .toBe('packageSize must be 100 characters or fewer');
    });

    it('counts packageSize in code points, not UTF-16 units', () => {
      expect(validateIngredientPayload({ name: 'X', packageSize: '\u{20BB7}'.repeat(100) })).toBeNull();
      expect(validateIngredientPayload({ name: 'X', packageSize: '\u{20BB7}'.repeat(101) }))
        .toBe('packageSize must be 100 characters or fewer');
    });

    it('stores packageSize trimmed, and as an empty string when missing or not a string', () => {
      expect(buildIngredientFields({ name: 'X', packageSize: '  18 oz ' }).packageSize).toBe('18 oz');
      expect(buildIngredientFields({ name: 'X' }).packageSize).toBe('');
      for (const value of [null, 18, ['18 oz'], {}]) {
        expect(buildIngredientFields({ name: 'X', packageSize: value }).packageSize).toBe('');
      }
    });

    it('leaves packageSize off a meal ingredient', () => {
      expect(buildMealIngredient({ name: 'X', packageSize: '18 oz' })).not.toHaveProperty('packageSize');
    });

    it('accepts store of 60 code points (after trimming) and rejects 61, on items and meal ingredients', () => {
      expect(STORE_MAX_LENGTH).toBe(60);
      const sixty = `${'s'.repeat(59)}\u{20BB7}`;
      for (const store of [sixty, '\u{20BB7}'.repeat(60), `  ${sixty}  `]) {
        expect(validateIngredientPayload({ name: 'X', store })).toBeNull();
        expect(validateMealPayload(withIngredients([{ name: 'X', store }]))).toBeNull();
        expect(buildIngredientFields({ name: 'X', store }).store).toBe(store.trim());
        expect(buildMealIngredient({ name: 'X', store }).store).toBe(store.trim());
      }
      for (const store of [`${sixty}s`, '\u{20BB7}'.repeat(61)]) {
        expect(validateIngredientPayload({ name: 'X', store })).toBe('store must be 60 characters or fewer');
        expect(validateMealPayload(withIngredients([{ name: 'Oats' }, { name: 'X', store }])))
          .toBe('store must be 60 characters or fewer for ingredient 2');
      }
    });

    it("stores an item's store trimmed, and as an empty string when missing or not a string", () => {
      expect(buildIngredientFields({ name: 'X', store: '  Costco  ' }).store).toBe('Costco');
      expect(buildIngredientFields({ name: 'X' }).store).toBe('');
      for (const store of [null, 123, ['Costco'], {}]) {
        expect(validateIngredientPayload({ name: 'X', store })).toBeNull();
        expect(buildIngredientFields({ name: 'X', store }).store).toBe('');
      }
    });

    it('still accepts missing, null and empty brand, barcode, notes and productUrl', () => {
      expect(validateIngredientPayload({ name: 'X' })).toBeNull();
      expect(validateIngredientPayload({ name: 'X', brand: null, barcode: null, notes: null, productUrl: null })).toBeNull();
      expect(validateIngredientPayload({ name: 'X', brand: '', barcode: '', notes: '', productUrl: '' })).toBeNull();
    });
  });
});

describe('meal ingredient item links (FAC-506)', () => {
  const hex = (n) => n.toString(16).padStart(24, '0');
  const ITEM = hex(1);
  const meal = (...ingredients) => ({ name: 'Bowl', servingsPerMeal: 1, ingredients });
  const row = (fields) => ({ name: 'Rice', servingsUsed: 1, ...fields });

  it('accepts itemId missing, null, empty or 24-character hex', () => {
    for (const itemId of [undefined, null, '', ITEM, 'ABCDEF0123456789abcdef01']) {
      expect(validateMealPayload(meal(row({ itemId })))).toBeNull();
    }
  });

  it('rejects any other itemId, naming the ingredient position', () => {
    for (const itemId of ['abc', hex(1).slice(1), `${ITEM}0`, 'g'.repeat(24), 5, {}, []]) {
      expect(validateMealPayload(meal(row({}), row({ itemId })))).toBe('Invalid itemId for ingredient 2');
    }
    expect(validateMealPayload(meal(row({ itemId: 'abc' })))).toBe('Invalid itemId for ingredient 1');
  });

  it('accepts backupItemIds missing, null, empty or up to 10 distinct ids', () => {
    const ten = Array.from({ length: 10 }, (_, i) => hex(i + 2));
    for (const backupItemIds of [undefined, null, [], [hex(2)], ten]) {
      expect(validateMealPayload(meal(row({ itemId: ITEM, backupItemIds })))).toBeNull();
    }
    expect(validateMealPayload(meal(row({ backupItemIds: [] })))).toBeNull();
    expect(validateMealPayload(meal(row({ itemId: '', backupItemIds: null })))).toBeNull();
  });

  it('rejects backups without a primary item', () => {
    for (const itemId of [undefined, null, '']) {
      expect(validateMealPayload(meal(row({ itemId, backupItemIds: [hex(2)] }))))
        .toBe('Backup items need a primary item for ingredient 1');
    }
    expect(validateMealPayload(meal(row({}), row({ backupItemIds: [hex(2)] }))))
      .toBe('Backup items need a primary item for ingredient 2');
  });

  it('rejects more than 10 backups', () => {
    const eleven = Array.from({ length: 11 }, (_, i) => hex(i + 2));
    expect(validateMealPayload(meal(row({}), row({ itemId: ITEM, backupItemIds: eleven }))))
      .toBe('At most 10 backup items for ingredient 2');
  });

  it('rejects a backupItemIds that is not an array, and backup ids that are not 24-character hex', () => {
    for (const backupItemIds of [hex(2), 5, {}, true]) {
      expect(validateMealPayload(meal(row({ itemId: ITEM, backupItemIds }))))
        .toBe('Invalid backup items for ingredient 1');
    }
    for (const bad of ['abc', '', null, 5, {}]) {
      expect(validateMealPayload(meal(row({ itemId: ITEM, backupItemIds: [hex(2), bad] }))))
        .toBe('Invalid backup item for ingredient 1');
    }
  });

  it('rejects a duplicate backup and a backup equal to the primary item', () => {
    expect(validateMealPayload(meal(row({ itemId: ITEM, backupItemIds: [hex(2), hex(2)] }))))
      .toBe('Duplicate backup item for ingredient 1');
    expect(validateMealPayload(meal(row({ itemId: ITEM, backupItemIds: [hex(2), ITEM] }))))
      .toBe('A backup item cannot be the primary item for ingredient 1');
  });

  it('stores itemId and backupItemIds but never backups or itemMissing', () => {
    const built = buildMealIngredient({
      ...row({}), itemId: ITEM, backupItemIds: [hex(2), hex(3)], backups: [{}], itemMissing: true, brand: 'B',
    });
    expect(built.itemId).toBe(ITEM);
    expect(built.backupItemIds).toEqual([hex(2), hex(3)]);
    expect(built).not.toHaveProperty('backups');
    expect(built).not.toHaveProperty('itemMissing');
    expect(built).not.toHaveProperty('brand');
  });

  it('copies backupItemIds rather than keeping the request array', () => {
    const backupItemIds = [hex(2)];
    expect(buildMealIngredient({ itemId: ITEM, backupItemIds }).backupItemIds).not.toBe(backupItemIds);
  });

  it('leaves itemId and backupItemIds off when they are empty or missing', () => {
    for (const itemId of [undefined, null, '']) {
      expect(buildMealIngredient(row({ itemId }))).not.toHaveProperty('itemId');
    }
    for (const backupItemIds of [undefined, null, []]) {
      expect(buildMealIngredient(row({ itemId: ITEM, backupItemIds }))).not.toHaveProperty('backupItemIds');
    }
  });

  it('builds a row without links exactly as before', () => {
    const input = row({ id: 'r1', sourceIngredientId: 'p1', caloriesPerServing: 100 });
    expect(Object.keys(buildMealIngredient(input))).not.toEqual(expect.arrayContaining(['itemId']));
    expect(buildMealIngredient(input)).toEqual(buildMealIngredient({ ...input, backups: [], itemMissing: false }));
  });

  it('round-trips through buildMealFields', () => {
    const fields = buildMealFields(meal(row({ itemId: ITEM, backupItemIds: [hex(2)] })));
    expect(fields.ingredients[0]).toMatchObject({ itemId: ITEM, backupItemIds: [hex(2)] });
  });
});

describe('validateGtinQuery', () => {
  const LENGTH = 'Enter a barcode of 8, 12, 13 or 14 digits.';

  it.each([undefined, null, '', '123', 'abc', ' 0036000291452', '0036000291452 ', '12345678901', '123456789012345', '00360002914.2', 36000291452])(
    'rejects %j as not a barcode', (value) => {
      expect(validateGtinQuery(value)).toBe(LENGTH);
    },
  );

  it('names a code with a wrong check digit', () => {
    expect(validateGtinQuery('9999999999993')).toBe(
      'The check digit of 9999999999993 is wrong. Check the number on the package and try again.',
    );
  });

  it.each(['96385074', '036000291452', '0036000291452', '00036000291452'])('accepts %s', (value) => {
    expect(validateGtinQuery(value)).toBeNull();
  });
});

describe('validateZipQuery', () => {
  it.each([undefined, null, '', '4520', '452021', '4520a', ' 45202', '45202 ', 45202, ['45202']])(
    'rejects %j', (value) => {
      expect(validateZipQuery(value)).toBe('Enter a 5-digit ZIP code');
    },
  );

  it.each(['45202', '00501'])('accepts %s', (value) => {
    expect(validateZipQuery(value)).toBeNull();
  });
});

describe('validateKrogerPriceQuery', () => {
  const UPC = 'Enter a barcode of 8 to 14 digits.';
  const LOCATION = 'Enter a Kroger store id of 1 to 20 letters or digits.';

  it.each([undefined, null, '', '12ab', '1234567', '123456789012345', 1234567890123])('rejects upc %j', (upc) => {
    expect(validateKrogerPriceQuery(upc, '01400943')).toBe(UPC);
  });

  it.each([undefined, null, '', 'bad-id!', '014 00943', 'a'.repeat(21), 1400943])('rejects locationId %j', (locationId) => {
    expect(validateKrogerPriceQuery('0001111060903', locationId)).toBe(LOCATION);
  });

  it.each([
    ['12345678', '1'],
    ['0001111060903', '01400943'],
    ['00011110609030', 'A'.repeat(20)],
  ])('accepts upc %s at %s', (upc, locationId) => {
    expect(validateKrogerPriceQuery(upc, locationId)).toBeNull();
  });
});
