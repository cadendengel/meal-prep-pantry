import { describe, it, expect } from 'vitest';
import { INGREDIENT_DEFAULTS, blankIngredient, fromPantry } from '../mealIngredient.js';
import { buildMealIngredient, buildIngredientFields } from '../../../lib/validation.js';

// Written out rather than read from INGREDIENT_DEFAULTS, so a changed default fails.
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
  price: null,
  notes: '',
  density: null,
};

const FULL = {
  name: 'Olive oil',
  productUrl: 'https://example.com/oil',
  barcode: '0123456789012',
  servingSizeQuantity: 15,
  servingSizeUnit: 'ml',
  servingsPerContainer: 33,
  caloriesPerServing: 120,
  proteinPerServing: 1,
  carbsPerServing: 2,
  fatPerServing: 14,
  price: 7.5,
  notes: 'Extra virgin',
  density: 0.91,
};

const PANTRY_ITEM = {
  ...FULL,
  id: 'p1',
  brand: 'Acme',
  userId: 'u1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  servingsUsed: 3,
};

describe('INGREDIENT_DEFAULTS', () => {
  it('holds each copied field with its blank value', () => {
    expect(INGREDIENT_DEFAULTS).toStrictEqual(BLANK);
  });
});

describe('blankIngredient', () => {
  it('has the blank value of every field and no pantry source', () => {
    const { id, ...fields } = blankIngredient();

    expect(id).toEqual(expect.any(String));
    expect(id).not.toBe('');
    expect(fields).toStrictEqual({ ...BLANK, servingsUsed: null });
  });

  it('gets a new id on every call', () => {
    expect(blankIngredient().id).not.toBe(blankIngredient().id);
  });

  it('has the same keys as the ingredient the API stores', () => {
    expect(Object.keys(blankIngredient()).sort()).toEqual(Object.keys(buildMealIngredient({})).sort());
  });
});

describe('fromPantry', () => {
  it('copies every field and links the pantry item', () => {
    const { id, ...fields } = fromPantry(PANTRY_ITEM);

    expect(id).toEqual(expect.any(String));
    expect(id).not.toBe(PANTRY_ITEM.id);
    expect(fields).toStrictEqual({ ...FULL, sourceIngredientId: 'p1', servingsUsed: null });
  });

  it('leaves the pantry item unchanged', () => {
    const item = { ...PANTRY_ITEM };
    fromPantry(item);

    expect(item).toStrictEqual(PANTRY_ITEM);
  });

  const EMPTY_COPY = { ...BLANK, name: 'Oats', servingSizeUnit: 'serving', sourceIngredientId: 'p1', servingsUsed: null };

  it('fills the blank values into an item that only has an id and a name', () => {
    const { id, ...fields } = fromPantry({ id: 'p1', name: 'Oats' });

    expect(fields).toStrictEqual(EMPTY_COPY);
  });

  it('treats null values like missing ones', () => {
    const nulls = Object.fromEntries(Object.keys(BLANK).map((field) => [field, null]));
    const { id, ...fields } = fromPantry({ ...nulls, id: 'p1', name: 'Oats' });

    expect(fields).toStrictEqual(EMPTY_COPY);
  });

  it("copies a missing name as ''", () => {
    expect(fromPantry({ id: 'p1' }).name).toBe('');
  });

  it('reads an unknown unit as a serving', () => {
    expect(fromPantry({ id: 'p1', servingSizeUnit: 'bucket' }).servingSizeUnit).toBe('serving');
  });

  it('keeps a price and calories of 0', () => {
    expect(fromPantry({ id: 'p1', price: 0, caloriesPerServing: 0 })).toMatchObject({
      price: 0,
      caloriesPerServing: 0,
    });
  });

  it('keeps every field the pantry API stores except brand and updatedAt', () => {
    const { brand, updatedAt, ...stored } = buildIngredientFields(PANTRY_ITEM);
    const { id, sourceIngredientId, servingsUsed, ...copied } = fromPantry({ ...stored, id: 'p1', brand, updatedAt });

    expect(Object.keys(copied).sort()).toEqual(Object.keys(stored).sort());
    expect(copied).toStrictEqual(stored);
  });
});
