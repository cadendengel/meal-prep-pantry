import { describe, it, expect } from 'vitest';
import { planMigration } from '../migrateMealItems.js';
import { resolveMealIngredients } from '../mealItems.js';
import { mealTotals } from '../../src/utils/mealCalc.js';

const ID_A = 'a'.repeat(24);
const ID_B = 'b'.repeat(24);
const ID_C = 'c'.repeat(24);
const ID_D = 'd'.repeat(24);

// Valid 24-hex ids, one per call, so plans are predictable.
function counterIds() {
  let next = 0;
  return () => {
    next += 1;
    return `e${String(next).padStart(23, '0')}`;
  };
}

function item(id, fields) {
  return {
    id,
    brand: '',
    barcode: '',
    servingSizeQuantity: 100,
    servingSizeUnit: 'g',
    servingsPerContainer: null,
    caloriesPerServing: 100,
    proteinPerServing: 5,
    carbsPerServing: 10,
    fatPerServing: 2,
    price: null,
    productUrl: '',
    notes: '',
    density: null,
    ...fields,
  };
}

function row(id, fields) {
  return {
    id,
    name: '',
    barcode: '',
    productUrl: '',
    notes: '',
    servingSizeQuantity: 100,
    servingSizeUnit: 'g',
    servingsPerContainer: null,
    caloriesPerServing: 100,
    proteinPerServing: 5,
    carbsPerServing: 10,
    fatPerServing: 2,
    servingsUsed: 1,
    price: null,
    density: null,
    ...fields,
  };
}

function plan(meals, items) {
  return planMigration(meals, items, { newId: counterIds() });
}

function itemIdOf(result, mealId, rowId) {
  const update = result.mealUpdates.find((entry) => entry.mealId === mealId);
  return update?.ingredients.find((entry) => entry.id === rowId)?.itemId;
}

describe('planMigration match rules', () => {
  it('links by source, then barcode, then name and brand (AC-1)', () => {
    const items = [
      item(ID_A, { name: 'Chicken' }),
      item(ID_B, { name: 'Beans', barcode: '0123456789012' }),
      item(ID_C, { name: 'Rice', brand: '' }),
    ];
    const meals = [{
      id: 'm1',
      name: 'Bowl',
      ingredients: [
        row('r1', { name: 'Old chicken name', sourceIngredientId: ID_A }),
        row('r2', { name: 'Black beans', barcode: ' 0123456789012 ' }),
        row('r3', { name: 'rice ' }),
      ],
    }];

    const result = plan(meals, items);

    expect(itemIdOf(result, 'm1', 'r1')).toBe(ID_A);
    expect(itemIdOf(result, 'm1', 'r2')).toBe(ID_B);
    expect(itemIdOf(result, 'm1', 'r3')).toBe(ID_C);
    expect(result.report).toMatchObject({
      mealsScanned: 1, linkedBySource: 1, linkedByBarcode: 1, linkedByName: 1, newItems: 0,
    });
    expect(result.newItems).toEqual([]);
    expect(result.report.links.map((link) => link.rule)).toEqual(['source', 'barcode', 'name']);
  });

  it('prefers the source item over a barcode or name match', () => {
    const items = [
      item(ID_A, { name: 'Source' }),
      item(ID_B, { name: 'Same', barcode: '111' }),
    ];
    const meals = [{ id: 'm1', name: 'M', ingredients: [row('r1', { name: 'Same', barcode: '111', sourceIngredientId: ID_A })] }];
    const result = plan(meals, items);
    expect(itemIdOf(result, 'm1', 'r1')).toBe(ID_A);
    expect(result.report.linkedBySource).toBe(1);
  });

  it('prefers a barcode match over a name match', () => {
    const items = [
      item(ID_A, { name: 'Oats' }),
      item(ID_B, { name: 'Rolled oats', barcode: '222' }),
    ];
    const meals = [{ id: 'm1', name: 'M', ingredients: [row('r1', { name: 'Oats', barcode: '222' })] }];
    const result = plan(meals, items);
    expect(itemIdOf(result, 'm1', 'r1')).toBe(ID_B);
    expect(result.report.linkedByBarcode).toBe(1);
  });

  it('falls through when sourceIngredientId names no item', () => {
    const items = [item(ID_B, { name: 'Oats' })];
    const meals = [{ id: 'm1', name: 'M', ingredients: [row('r1', { name: 'oats', sourceIngredientId: ID_D })] }];
    const result = plan(meals, items);
    expect(itemIdOf(result, 'm1', 'r1')).toBe(ID_B);
    expect(result.report.linkedByName).toBe(1);
  });

  it('takes the first item by name when several share a barcode', () => {
    const items = [
      item(ID_A, { name: 'Zucchini', barcode: '333' }),
      item(ID_B, { name: 'Apple', barcode: '333 ' }),
    ];
    const meals = [{ id: 'm1', name: 'M', ingredients: [row('r1', { name: 'x', barcode: '333' })] }];
    expect(itemIdOf(plan(meals, items), 'm1', 'r1')).toBe(ID_B);
  });

  it('matches name and brand when the row has a brand', () => {
    const items = [
      item(ID_A, { name: 'Milk', brand: 'Acme' }),
      item(ID_B, { name: 'Milk', brand: 'Best' }),
    ];
    const meals = [{ id: 'm1', name: 'M', ingredients: [row('r1', { name: 'MILK', brand: ' best ' })] }];
    expect(itemIdOf(plan(meals, items), 'm1', 'r1')).toBe(ID_B);
  });

  it('links a row without a brand to the only item with that name, whatever its brand', () => {
    const items = [item(ID_A, { name: 'Milk', brand: 'Acme' })];
    const meals = [{ id: 'm1', name: 'M', ingredients: [row('r1', { name: 'milk' })] }];
    const result = plan(meals, items);
    expect(itemIdOf(result, 'm1', 'r1')).toBe(ID_A);
    expect(result.report.linkedByName).toBe(1);
  });

  it('plans a new item for an ambiguous name without a brand (AC-3)', () => {
    const items = [
      item(ID_A, { name: 'Milk', brand: 'Acme' }),
      item(ID_B, { name: 'Milk', brand: 'Best' }),
    ];
    const meals = [{ id: 'm1', name: 'M', ingredients: [row('r1', { name: 'Milk' })] }];
    const result = plan(meals, items);
    const linked = itemIdOf(result, 'm1', 'r1');
    expect(linked).not.toBe(ID_A);
    expect(linked).not.toBe(ID_B);
    expect(result.newItems).toHaveLength(1);
    expect(result.newItems[0]).toMatchObject({ id: linked, name: 'Milk', brand: '' });
    expect(result.report.newItems).toBe(1);
  });

  it('does not link a row with a brand to an item with another brand', () => {
    const items = [item(ID_A, { name: 'Milk', brand: 'Acme' })];
    const meals = [{ id: 'm1', name: 'M', ingredients: [row('r1', { name: 'Milk', brand: 'Best' })] }];
    const result = plan(meals, items);
    expect(itemIdOf(result, 'm1', 'r1')).not.toBe(ID_A);
    expect(result.newItems).toHaveLength(1);
  });

  it('shares one new item between rows of the same new product (AC-2)', () => {
    const meals = [
      { id: 'm1', name: 'Tacos', ingredients: [row('r1', { name: 'Salsa', caloriesPerServing: 10 })] },
      { id: 'm2', name: 'Nachos', ingredients: [row('r2', { name: 'Salsa', caloriesPerServing: 10 })] },
    ];
    const result = plan(meals, []);
    expect(result.newItems).toHaveLength(1);
    expect(itemIdOf(result, 'm1', 'r1')).toBe(result.newItems[0].id);
    expect(itemIdOf(result, 'm2', 'r2')).toBe(result.newItems[0].id);
    expect(result.report.newItems).toBe(1);
    expect(result.report.linkedByName).toBe(1);
  });

  it('lets a later row match a planned item by barcode', () => {
    const meals = [
      { id: 'm1', name: 'A', ingredients: [row('r1', { name: 'Salsa', barcode: '444' })] },
      { id: 'm2', name: 'B', ingredients: [row('r2', { name: 'Hot salsa', barcode: '444' })] },
    ];
    const result = plan(meals, []);
    expect(result.newItems).toHaveLength(1);
    expect(itemIdOf(result, 'm2', 'r2')).toBe(result.newItems[0].id);
    expect(result.report.linkedByBarcode).toBe(1);
  });

  it('builds the new item from the row with buildIngredientFields, without brand, notes or updatedAt', () => {
    const meals = [{
      id: 'm1',
      name: 'M',
      ingredients: [row('r1', {
        name: '  Salsa ', notes: 'meal note', barcode: ' 555 ', caloriesPerServing: '10', price: 3, servingsPerContainer: 4,
      })],
    }];
    const [created] = plan(meals, []).newItems;
    expect(created).toEqual({
      id: `e${'1'.padStart(23, '0')}`,
      name: 'Salsa',
      brand: '',
      barcode: '555',
      servingSizeQuantity: 100,
      servingSizeUnit: 'g',
      servingsPerContainer: 4,
      caloriesPerServing: 10,
      proteinPerServing: 5,
      carbsPerServing: 10,
      fatPerServing: 2,
      price: 3,
      productUrl: '',
      store: '',
      notes: '',
      packageSize: '',
      density: null,
    });
  });

  it('makes 24-hex ObjectId ids by default', () => {
    const meals = [{ id: 'm1', name: 'M', ingredients: [row('r1', { name: 'Salsa' })] }];
    const { newItems } = planMigration(meals, []);
    expect(newItems[0].id).toMatch(/^[0-9a-f]{24}$/);
  });
});

describe('planMigration keeps rows intact', () => {
  it('only adds itemId and keeps every stored field, even an unknown unit (AC-4)', () => {
    const stored = row('r1', {
      name: 'Flour',
      notes: 'sifted',
      servingSize: '1 cup (120 g)',
      servingSizeUnit: 'cups',
      sourceIngredientId: 'gone',
      extra: { kept: true },
    });
    const before = structuredClone(stored);
    const result = plan([{ id: 'm1', name: 'Bread', ingredients: [stored] }], []);
    const [after] = result.mealUpdates[0].ingredients;
    const { itemId, ...rest } = after;
    expect(rest).toEqual(before);
    expect(itemId).toBe(result.newItems[0].id);
    expect(stored).toEqual(before);
  });

  it('skips and reports rows with a blank or missing name (AC-4)', () => {
    const blankRows = [
      row('r1', { name: '' }),
      row('r2', { name: '   ' }),
      row('r3', { name: '\u0085\u00a0' }),
      row('r4', { name: undefined }),
      row('r5', { name: 42 }),
    ];
    const ingredients = [...blankRows, row('r6', { name: 'Rice' })];
    const result = plan([{ id: 'm1', name: 'M', ingredients }], []);
    const updated = result.mealUpdates[0].ingredients;
    blankRows.forEach((blank, index) => expect(updated[index]).toBe(blank));
    expect(result.report.skipped.map((entry) => [entry.rowId, entry.reason])).toEqual([
      ['r1', 'blank name'], ['r2', 'blank name'], ['r3', 'blank name'], ['r4', 'blank name'], ['r5', 'blank name'],
    ]);
    expect(result.newItems).toHaveLength(1);
  });

  it('leaves rows that already have an itemId alone and writes nothing for a fully linked meal', () => {
    const linked = row('r1', { name: 'Rice', itemId: ID_D });
    const result = plan([{ id: 'm1', name: 'M', ingredients: [linked] }], [item(ID_A, { name: 'Rice' })]);
    expect(result.mealUpdates).toEqual([]);
    expect(result.newItems).toEqual([]);
    expect(result.report).toMatchObject({ alreadyLinked: 1, linkedBySource: 0, linkedByBarcode: 0, linkedByName: 0, newItems: 0 });
  });

  it('keeps the order of rows and returns the whole array for a changed meal', () => {
    const ingredients = [
      row('r1', { name: 'Rice', itemId: ID_A }),
      row('r2', { name: 'Beans' }),
      'junk',
    ];
    const result = plan([{ id: 'm1', name: 'M', ingredients }], [item(ID_A, { name: 'Rice' }), item(ID_B, { name: 'Beans' })]);
    expect(result.mealUpdates[0].ingredients).toEqual([ingredients[0], { ...ingredients[1], itemId: ID_B }, 'junk']);
    expect(result.report.skipped).toEqual([{ mealId: 'm1', mealName: 'M', rowId: null, rowName: null, reason: 'not an object' }]);
  });

  it('handles old rows with missing or non-string fields', () => {
    const items = [
      item(ID_A, { name: 'Rice', barcode: undefined }),
      { id: ID_B, name: 42 },
      'not an item',
      { name: 'No id' },
    ];
    const ingredients = [
      { id: 'r1', name: 'rice', barcode: 123, brand: null, sourceIngredientId: 7 },
      { name: 'Oil', caloriesPerServing: '120', servingsUsed: '1' },
    ];
    const result = plan([{ id: 'm1', name: 'M', ingredients }, { id: 'm2', name: 'Empty', ingredients: 'x' }, null], items);
    const updated = result.mealUpdates[0].ingredients;
    expect(updated[0].itemId).toBe(ID_A);
    expect(updated[1]).toEqual({ ...ingredients[1], itemId: result.newItems[0].id });
    expect(result.newItems[0]).toMatchObject({ name: 'Oil', caloriesPerServing: 120, servingSizeUnit: 'serving' });
    expect(result.report.mealsScanned).toBe(2);
    expect(result.mealUpdates).toHaveLength(1);
  });

  it('returns an empty plan for missing input', () => {
    for (const [meals, items] of [[undefined, undefined], [null, null], ['x', 'y']]) {
      const result = planMigration(meals, items);
      expect(result.newItems).toEqual([]);
      expect(result.mealUpdates).toEqual([]);
      expect(result.report.mealsScanned).toBe(0);
    }
  });

  it('plans nothing on a second pass over its own result', () => {
    const items = [item(ID_A, { name: 'Rice' })];
    const meals = [{ id: 'm1', name: 'M', ingredients: [row('r1', { name: 'rice' }), row('r2', { name: 'Salsa' })] }];
    const first = plan(meals, items);
    const second = plan(
      [{ ...meals[0], ingredients: first.mealUpdates[0].ingredients }],
      [...items, ...first.newItems],
    );
    expect(second.mealUpdates).toEqual([]);
    expect(second.newItems).toEqual([]);
    expect(second.report).toMatchObject({ linkedBySource: 0, linkedByBarcode: 0, linkedByName: 0, newItems: 0, alreadyLinked: 2 });
  });
});

describe('planMigration macros and differences', () => {
  it('keeps the meal totals when the copied values equal their items (AC-5)', () => {
    const items = [
      item(ID_A, { name: 'Chicken', caloriesPerServing: 165, proteinPerServing: 31, carbsPerServing: 0, fatPerServing: 3.6 }),
      item(ID_B, { name: 'Rice', barcode: '666', caloriesPerServing: 130, proteinPerServing: 2.7, carbsPerServing: 28, fatPerServing: 0.3 }),
    ];
    const before = [
      row('r1', { name: 'Chicken', sourceIngredientId: ID_A, caloriesPerServing: 165, proteinPerServing: 31, carbsPerServing: 0, fatPerServing: 3.6, servingsUsed: 2 }),
      row('r2', { name: 'White rice', barcode: '666', caloriesPerServing: '130', proteinPerServing: 2.7, carbsPerServing: 28, fatPerServing: 0.3, servingsUsed: 1.5 }),
      row('r3', { name: 'Salsa', caloriesPerServing: 10, proteinPerServing: 0.5, carbsPerServing: 2, fatPerServing: 0, servingsUsed: 3 }),
    ];
    const result = plan([{ id: 'm1', name: 'Bowl', ingredients: before }], items);
    const after = result.mealUpdates[0].ingredients;

    expect(after.every((entry) => typeof entry.itemId === 'string')).toBe(true);
    expect(mealTotals(resolveMealIngredients(after, [...items, ...result.newItems])))
      .toEqual(mealTotals(resolveMealIngredients(before, items)));
    expect(result.report.differences).toEqual([]);
  });

  it('reports a linked row whose values differ from its item (AC-6)', () => {
    const items = [item(ID_A, { name: 'Greek yogurt', caloriesPerServing: 200 })];
    const meals = [{ id: 'm1', name: 'Breakfast', ingredients: [row('r1', { name: 'Yogurt', sourceIngredientId: ID_A, caloriesPerServing: 150 })] }];
    const result = plan(meals, items);
    expect(result.report.differences).toEqual([{
      mealId: 'm1', mealName: 'Breakfast', rowName: 'Yogurt', itemName: 'Greek yogurt', itemId: ID_A, fields: ['caloriesPerServing'],
    }]);
    expect(result.mealUpdates[0].ingredients[0]).toMatchObject({ itemId: ID_A, caloriesPerServing: 150 });
  });

  it('reports serving size, unit and price differences, and an unknown unit against a new item', () => {
    const items = [item(ID_A, { name: 'Oats', servingSizeQuantity: 40, servingSizeUnit: 'g', price: 4 })];
    const meals = [{
      id: 'm1',
      name: 'M',
      ingredients: [
        row('r1', { name: 'oats', servingSizeQuantity: 50, servingSizeUnit: 'oz', price: 5 }),
        row('r2', { name: 'Flour', servingSizeUnit: 'cups' }),
      ],
    }];
    const { report } = plan(meals, items);
    expect(report.differences.map((entry) => [entry.rowName, entry.fields])).toEqual([
      ['oats', ['servingSizeQuantity', 'servingSizeUnit', 'price']],
      ['Flour', ['servingSizeUnit']],
    ]);
  });
});
