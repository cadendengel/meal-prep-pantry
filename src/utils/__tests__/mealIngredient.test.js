import { describe, it, expect } from 'vitest';
import { MEAL_INGREDIENT_DEFAULTS, blankIngredient, fromPantry } from '../mealIngredient.js';
import { buildIngredientFields, buildMealIngredient } from '../../../lib/validation.js';

// Stored on a pantry item and deliberately not copied into a meal.
const PANTRY_ONLY_FIELDS = ['brand', 'updatedAt'];

// Written out rather than read from MEAL_INGREDIENT_DEFAULTS, so a changed default fails.
const BLANK = {
  name: '',
  productUrl: '',
  barcode: '',
  servingSizeQuantity: null,
  servingSizeUnit: 'g',
  servingsPerContainer: null,
  caloriesPerServing: null,
  proteinPerServing: null,
  carbsPerServing: null,
  fatPerServing: null,
  servingsUsed: null,
  price: null,
  notes: '',
  density: null,
};

describe('blankIngredient', () => {
  it('returns the blank values with an id', () => {
    const row = blankIngredient();

    expect(row).toStrictEqual({ id: expect.any(String), ...BLANK });
    expect(row.id).not.toBe('');
    expect(MEAL_INGREDIENT_DEFAULTS).toStrictEqual(BLANK);
  });

  it('returns a new object with a new id on each call', () => {
    const first = blankIngredient();
    const second = blankIngredient();
    first.name = 'Rice';

    expect(second.name).toBe('');
    expect(second.id).not.toBe(first.id);
    expect(MEAL_INGREDIENT_DEFAULTS.name).toBe('');
  });
});

describe('fromPantry', () => {
  const fields = {
    name: 'Olive oil',
    productUrl: 'https://example.com/oil',
    barcode: '0123456789012',
    servingSizeQuantity: 0.25,
    servingSizeUnit: 'cup',
    servingsPerContainer: 16,
    caloriesPerServing: 480,
    proteinPerServing: 1,
    carbsPerServing: 2,
    fatPerServing: 56,
    price: 0,
    notes: 'Extra virgin',
    density: 0.5283,
  };
  const item = {
    ...fields,
    id: 'pantry-1',
    userId: 'user-1',
    brand: 'Acme',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-02-01T00:00:00.000Z',
    servingsUsed: 3,
  };

  it('keeps every field of a full pantry item and nothing else', () => {
    const row = fromPantry(item);

    expect(row).toStrictEqual({
      ...fields,
      id: expect.any(String),
      sourceIngredientId: 'pantry-1',
      servingsUsed: null,
    });
    expect(row.id).not.toBe('pantry-1');
    expect(fromPantry(item).id).not.toBe(row.id);
  });

  it('does not change the item passed in', () => {
    const original = structuredClone(item);
    fromPantry(item);

    expect(item).toStrictEqual(original);
  });

  const emptied = {
    ...BLANK,
    name: 'Oats',
    servingSizeUnit: 'serving',
    id: expect.any(String),
    sourceIngredientId: 'p1',
  };

  it('fills the fields an old item is missing', () => {
    expect(fromPantry({ id: 'p1', name: 'Oats' })).toStrictEqual(emptied);
  });

  it('fills the fields an old item holds as null', () => {
    const nulls = Object.fromEntries(Object.keys(BLANK).map((field) => [field, null]));

    expect(fromPantry({ ...nulls, id: 'p1', name: 'Oats' })).toStrictEqual(emptied);
  });

  it("copies a missing name as ''", () => {
    expect(fromPantry({ id: 'p1' }).name).toBe('');
  });

  it('reads an unknown unit as "serving"', () => {
    expect(fromPantry({ id: 'p1', name: 'Oats', servingSizeUnit: 'bucket' }).servingSizeUnit).toBe('serving');
  });

  it('keeps a price and calories of 0', () => {
    expect(fromPantry({ id: 'p1', price: 0, caloriesPerServing: 0 })).toMatchObject({
      price: 0,
      caloriesPerServing: 0,
    });
  });
});

describe('field list', () => {
  it('has every field the API stores for a pantry item', () => {
    const missing = Object.keys(buildIngredientFields({ name: 'x' })).filter(
      (field) => !PANTRY_ONLY_FIELDS.includes(field) && !Object.hasOwn(MEAL_INGREDIENT_DEFAULTS, field)
    );

    expect(missing).toEqual([]);
  });

  it('copies the values the pantry API stores unchanged', () => {
    const stored = buildIngredientFields({
      name: 'Olive oil',
      servingSizeQuantity: 15,
      servingSizeUnit: 'ml',
      price: 7.5,
      density: 0.91,
    });
    const row = fromPantry({ ...stored, id: 'p1' });
    const shared = Object.keys(stored).filter((field) => !PANTRY_ONLY_FIELDS.includes(field));

    for (const field of shared) {
      expect(row[field], field).toStrictEqual(stored[field]);
    }
  });

  it('gives a blank row the fields the API stores for a meal ingredient', () => {
    expect(Object.keys(blankIngredient()).sort()).toEqual(Object.keys(buildMealIngredient({})).sort());
  });
});
