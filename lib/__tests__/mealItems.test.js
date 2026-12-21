import { describe, it, expect } from 'vitest';
import { ITEM_FIELDS, MEAL_ROW_UNITS, resolveMealIngredients, mealsUsingItem } from '../mealItems.js';
import { MEAL_UNITS, validateMealPayload } from '../validation.js';

describe('ITEM_FIELDS', () => {
  it('lists every item field except notes', () => {
    expect(ITEM_FIELDS).toEqual([
      'name', 'brand', 'barcode', 'servingSizeQuantity', 'servingSizeUnit', 'servingsPerContainer',
      'caloriesPerServing', 'proteinPerServing', 'carbsPerServing', 'fatPerServing', 'price',
      'productUrl', 'store', 'density',
    ]);
  });
});

describe('resolveMealIngredients', () => {
  it("gives a linked row and its backups each item's own store", () => {
    const [row] = resolveMealIngredients(
      [{ id: 'r1', itemId: 'I1', store: 'Old store', backupItemIds: ['I2', 'I3'] }],
      [{ id: 'I1', name: 'Oats', store: 'Costco' }, { id: 'I2', name: 'Oats B', store: 'Aldi' }, { id: 'I3', name: 'Oats C' }],
    );
    expect(row.store).toBe('Costco');
    // An item saved before the field existed has none.
    expect(row.backups.map((b) => b.store)).toEqual(['Aldi', undefined]);
  });

  it('returns [] for ingredients that are not an array', () => {
    for (const ingredients of [undefined, null, 'x', {}, 3]) {
      expect(resolveMealIngredients(ingredients, [])).toEqual([]);
    }
  });

  it('overlays a linked row with the current item, keeping servingsUsed, notes and id', () => {
    const [row] = resolveMealIngredients(
      [{ id: 'r1', itemId: 'I1', servingsUsed: 2, caloriesPerServing: 100, notes: 'meal note' }],
      [{ id: 'I1', name: 'Rice', caloriesPerServing: 150, notes: 'item note', userId: 'u1' }],
    );
    expect(row).toEqual({
      id: 'r1',
      itemId: 'I1',
      name: 'Rice',
      caloriesPerServing: 150,
      servingsUsed: 2,
      notes: 'meal note',
      backupItemIds: undefined,
      backups: [],
      itemMissing: false,
    });
    expect(row).not.toHaveProperty('userId');
  });

  it('copies every ITEM_FIELDS value from the item', () => {
    const item = { id: 'I1' };
    ITEM_FIELDS.forEach((field, index) => { item[field] = `v${index}`; });
    item.servingSizeUnit = 'tbsp';
    const [row] = resolveMealIngredients([{ id: 'r1', itemId: 'I1' }], [item]);
    for (const field of ITEM_FIELDS) expect(row[field]).toBe(item[field]);
  });

  it('does not copy fields an old item record lacks, but copies null', () => {
    const [row] = resolveMealIngredients(
      [{ id: 'r1', itemId: 'I1', name: 'Old', density: 1.03, price: 4, brand: 'B' }],
      [{ id: 'I1', name: 'New', density: undefined, price: null }],
    );
    expect(row.name).toBe('New');
    expect(row.density).toBe(1.03);
    expect(row.brand).toBe('B');
    expect(row.price).toBeNull();
  });

  it('keeps the stored copy and flags itemMissing when the item is gone', () => {
    const stored = { id: 'r1', itemId: 'I9', name: 'Rice', caloriesPerServing: 100, servingsUsed: 1, notes: '' };
    const [row] = resolveMealIngredients([stored], [{ id: 'I1', caloriesPerServing: 150 }]);
    expect(row).toEqual({ ...stored, backupItemIds: undefined, backups: [], itemMissing: true });
  });

  it('returns a row with no itemId unchanged, with backups [] and no itemMissing', () => {
    const stored = {
      id: 'r1', sourceIngredientId: 'I1', name: 'Oats', caloriesPerServing: 120, proteinPerServing: 5,
      servingsUsed: 1.5, servingSizeQuantity: 40, servingSizeUnit: 'g', price: 3, notes: 'n',
    };
    for (const extra of [{}, { itemId: '' }, { itemId: null }]) {
      const input = { ...stored, ...extra };
      const [row] = resolveMealIngredients([input], [{ id: 'I1', name: 'Changed', caloriesPerServing: 999 }]);
      expect(row).toEqual({ ...input, backups: [] });
      expect(row).not.toHaveProperty('itemMissing');
      expect(row).not.toBe(input);
    }
  });

  it('resolves backups in order and skips unknown ids and the primary id', () => {
    const items = [
      { id: 'I1', name: 'Rice' },
      { id: 'B1', name: 'Rice B1', caloriesPerServing: 140, notes: 'x', userId: 'u1' },
      { id: 'B2', name: 'Rice B2', caloriesPerServing: 160 },
    ];
    const [row] = resolveMealIngredients(
      [{ id: 'r1', itemId: 'I1', backupItemIds: ['B2', 'gone', 'I1', 'B1'] }],
      items,
    );
    expect(row.backupItemIds).toEqual(['B2', 'gone', 'I1', 'B1']);
    expect(row.backups).toEqual([
      { id: 'B2', name: 'Rice B2', caloriesPerServing: 160 },
      { id: 'B1', name: 'Rice B1', caloriesPerServing: 140 },
    ]);
  });

  it('resolves backups for a row whose primary item is missing', () => {
    const [row] = resolveMealIngredients(
      [{ id: 'r1', itemId: 'gone', backupItemIds: ['B1'] }],
      [{ id: 'B1', name: 'Backup' }],
    );
    expect(row.itemMissing).toBe(true);
    expect(row.backups).toEqual([{ id: 'B1', name: 'Backup' }]);
  });

  it('uses [] for backups when backupItemIds is not an array', () => {
    const [row] = resolveMealIngredients([{ id: 'r1', itemId: 'I1', backupItemIds: 'B1' }], [{ id: 'I1' }, { id: 'B1' }]);
    expect(row.backups).toEqual([]);
  });

  it('passes rows that are not objects through and ignores bad items', () => {
    const rows = resolveMealIngredients([null, 'x', { id: 'r1', itemId: 'I1', name: 'Kept' }], [null, { name: 'no id' }, 'x']);
    expect(rows[0]).toBeNull();
    expect(rows[1]).toBe('x');
    expect(rows[2].name).toBe('Kept');
    expect(rows[2].itemMissing).toBe(true);
  });

  it('works with no items list', () => {
    const [row] = resolveMealIngredients([{ id: 'r1', itemId: 'I1' }], undefined);
    expect(row.itemMissing).toBe(true);
  });
});

describe('mealsUsingItem', () => {
  it('names each meal once, primary winning over backup', () => {
    const meals = [
      { id: 'A', name: 'Meal A', ingredients: [{ itemId: 'X', backupItemIds: ['I1'] }, { itemId: 'I1' }] },
      { id: 'B', name: 'Meal B', ingredients: [{ itemId: 'X', backupItemIds: ['I1'] }, { itemId: 'Y', backupItemIds: ['I1'] }] },
      { id: 'C', name: 'Meal C', ingredients: [{ sourceIngredientId: 'I1' }] },
    ];
    expect(mealsUsingItem(meals, 'I1')).toEqual([
      { id: 'A', name: 'Meal A', role: 'primary' },
      { id: 'B', name: 'Meal B', role: 'backup' },
    ]);
  });

  it('skips meals and rows of older or broken shapes without throwing', () => {
    const meals = [
      null,
      'meal',
      { id: 'A', name: 'A', ingredients: null },
      { id: 'B', name: 'B' },
      { id: 'C', name: 'C', ingredients: [null, 'x', { name: 'old' }, { itemId: 'Z', backupItemIds: 'I1' }] },
      { id: 'D', name: 'D', ingredients: [{ itemId: 'I1' }] },
    ];
    expect(mealsUsingItem(meals, 'I1')).toEqual([{ id: 'D', name: 'D', role: 'primary' }]);
  });

  it('returns [] for a bad meals list or itemId', () => {
    const meals = [{ id: 'A', name: 'A', ingredients: [{ itemId: '' }] }];
    expect(mealsUsingItem(null, 'I1')).toEqual([]);
    expect(mealsUsingItem(meals, '')).toEqual([]);
    expect(mealsUsingItem(meals, undefined)).toEqual([]);
  });
});

describe('old item units', () => {
  it('MEAL_ROW_UNITS equals the meal validator units', () => {
    expect(MEAL_ROW_UNITS).toEqual(MEAL_UNITS);
  });

  it('reads an unknown unit saved before units were checked as serving', () => {
    const items = [{ id: 'I1', name: 'Old Rice', servingSizeQuantity: 1, servingSizeUnit: 'cups', backupOf: 'x' }];
    const [row] = resolveMealIngredients([{ id: 'r1', itemId: 'I1', name: 'Old Rice', servingSizeUnit: 'serving', servingsUsed: 1, backupItemIds: ['I2'] }], [...items, { id: 'I2', name: 'B', servingSizeUnit: 'bags' }]);
    expect(row.servingSizeUnit).toBe('serving');
    expect(row.backups[0].servingSizeUnit).toBe('serving');
  });

  it('keeps a known unit', () => {
    const [row] = resolveMealIngredients([{ id: 'r1', itemId: 'I1', servingsUsed: 1 }], [{ id: 'I1', name: 'Oats', servingSizeUnit: 'cup' }]);
    expect(row.servingSizeUnit).toBe('cup');
  });

  it('a meal resolved from an old-unit item can be posted back (Duplicate)', () => {
    const ingredients = resolveMealIngredients(
      [{ id: 'r1', itemId: '0123456789abcdef01234567', name: 'Old Rice', servingSizeUnit: 'serving', servingsUsed: 1 }],
      [{ id: '0123456789abcdef01234567', name: 'Old Rice', servingSizeQuantity: 1, servingSizeUnit: 'cups', caloriesPerServing: 200 }],
    ).map(({ backups, itemMissing, ...stored }) => stored);
    const payload = { name: 'Copy', servingsPerMeal: 1, servingUnit: 'g', ingredients };
    expect(validateMealPayload(payload)).toBeNull();
  });
});
