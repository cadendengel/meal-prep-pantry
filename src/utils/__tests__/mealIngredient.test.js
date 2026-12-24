import { describe, it, expect } from 'vitest';
import { MEAL_INGREDIENT_DEFAULTS, blankIngredient, fromPantry, findPantryMatch, matchPantryItem, rowBackups, rowFieldsForUpdate } from '../mealIngredient.js';
import { buildIngredientFields, buildMealIngredient } from '../../../lib/validation.js';

// Stored on a pantry item and deliberately not copied into a meal.
const PANTRY_ONLY_FIELDS = ['brand', 'packageSize', 'updatedAt'];

// Written out rather than read from MEAL_INGREDIENT_DEFAULTS, so a changed default fails.
const BLANK = {
  name: '',
  productUrl: '',
  store: '',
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

  it('is not linked to an item', () => {
    expect(Object.hasOwn(blankIngredient(), 'itemId')).toBe(false);
  });
});

describe('fromPantry', () => {
  const fields = {
    name: 'Olive oil',
    productUrl: 'https://example.com/oil',
    store: 'Costco',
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
      itemId: 'pantry-1',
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
    itemId: 'p1',
  };

  it('fills the fields an old item is missing', () => {
    expect(fromPantry({ id: 'p1', name: 'Oats' })).toStrictEqual(emptied);
  });

  it('fills the fields an old item holds as null', () => {
    const nulls = Object.fromEntries(Object.keys(BLANK).map((field) => [field, null]));

    expect(fromPantry({ ...nulls, id: 'p1', name: 'Oats' })).toStrictEqual(emptied);
  });

  it('links the row to the item, with servingsUsed unset (AC-8)', () => {
    const row = fromPantry({ id: 'I1', name: 'Oats', caloriesPerServing: 150 });

    expect(row).toMatchObject({
      itemId: 'I1',
      sourceIngredientId: 'I1',
      caloriesPerServing: 150,
      servingsUsed: null,
    });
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

describe('findPantryMatch', () => {
  const peanut = { id: 'p1', name: 'Peanut Butter', barcode: '9999999999999', brand: 'Testbrand' };
  const oats = { id: 'p2', name: 'Oats', barcode: ' 1234567890123 ' };
  const noBarcode = { id: 'p3', name: 'Salt' };
  const pantry = [noBarcode, peanut, oats];

  it('returns the item named by sourceIngredientId', () => {
    expect(findPantryMatch({ sourceIngredientId: 'p2', barcode: '' }, pantry)).toBe(oats);
  });

  it('prefers the sourceIngredientId over another item with the same barcode', () => {
    expect(findPantryMatch({ sourceIngredientId: 'p2', barcode: '9999999999999' }, pantry)).toBe(oats);
  });

  it('matches by trimmed barcode when sourceIngredientId is missing', () => {
    expect(findPantryMatch({ barcode: '1234567890123  ' }, pantry)).toBe(oats);
    expect(findPantryMatch({ barcode: '9999999999999' }, pantry)).toBe(peanut);
  });

  it('matches a GTIN-14 row to an item saved with the 13 or 12 digit form', () => {
    const oldItem = { id: 'p7', barcode: '9999999999994' };
    const upcItem = { id: 'p8', barcode: '036000291452' };
    expect(findPantryMatch({ barcode: '09999999999994' }, [noBarcode, oldItem])).toBe(oldItem);
    expect(findPantryMatch({ barcode: '00036000291452' }, [oldItem, upcItem])).toBe(upcItem);
    expect(findPantryMatch({ barcode: '09999999999994' }, [upcItem])).toBeNull();
  });

  it('matches by barcode when sourceIngredientId points to no item', () => {
    expect(findPantryMatch({ sourceIngredientId: 'deleted', barcode: '9999999999999' }, pantry)).toBe(peanut);
  });

  it('returns the first item with the barcode', () => {
    const twin = { id: 'p4', barcode: '9999999999999' };
    expect(findPantryMatch({ barcode: '9999999999999' }, [peanut, twin])).toBe(peanut);
  });

  it('returns null for an empty or whitespace barcode', () => {
    expect(findPantryMatch({ barcode: '' }, pantry)).toBeNull();
    expect(findPantryMatch({ barcode: '   ' }, [...pantry, { id: 'p5', barcode: '' }, { id: 'p6', barcode: '  ' }])).toBeNull();
  });

  it('returns null for a row with no barcode, sourceIngredientId or name fields', () => {
    expect(findPantryMatch({ caloriesPerServing: 100 }, pantry)).toBeNull();
  });

  it('returns null for sourceIngredientId null or not a string', () => {
    expect(findPantryMatch({ sourceIngredientId: null, barcode: null }, pantry)).toBeNull();
    expect(findPantryMatch({ sourceIngredientId: 1, barcode: 9999999999999 }, [{ id: 1, barcode: 9999999999999 }])).toBeNull();
    expect(findPantryMatch({ sourceIngredientId: '' }, [{ id: '' }])).toBeNull();
  });

  it('returns null when sourceIngredientId points to no item and there is no barcode', () => {
    expect(findPantryMatch({ sourceIngredientId: 'deleted', barcode: '' }, pantry)).toBeNull();
  });

  it('returns null for an empty or missing pantry', () => {
    expect(findPantryMatch({ sourceIngredientId: 'p1', barcode: '9999999999999' }, [])).toBeNull();
    expect(findPantryMatch({ sourceIngredientId: 'p1', barcode: '9999999999999' }, undefined)).toBeNull();
    expect(findPantryMatch(undefined, pantry)).toBeNull();
  });

  it('never matches items without a barcode field', () => {
    expect(findPantryMatch({ barcode: 'undefined' }, [noBarcode])).toBeNull();
  });
});

describe('matchPantryItem', () => {
  it('reports how the item matched', () => {
    const items = [{ id: 'a', name: 'Cola', barcode: '0036000291452' }, { id: 'b', name: 'Oats' }];
    expect(matchPantryItem({ sourceIngredientId: 'b', name: 'x' }, items)).toEqual({ item: items[1], reason: 'source' });
    expect(matchPantryItem({ barcode: '036000291452' }, items)).toEqual({ item: items[0], reason: 'barcode' });
    expect(matchPantryItem({ name: 'oats' }, items)).toEqual({ item: items[1], reason: 'name' });
    expect(matchPantryItem({ name: 'Rice' }, items)).toBeNull();
  });

  it('matches 036000291452 to 0036000291452 in either direction', () => {
    const items = [{ id: 'a', name: 'Cola', barcode: '0036000291452' }];
    expect(matchPantryItem({ barcode: '036000291452' }, items).reason).toBe('barcode');
    expect(matchPantryItem({ barcode: '0036000291452' }, [{ id: 'b', barcode: '036000291452' }]).reason).toBe('barcode');
  });

  it('prefers a barcode match over an earlier name match', () => {
    const sameName = { id: 'a', name: 'Oats' };
    const sameCode = { id: 'b', name: 'Other', barcode: '9999999999994' };
    expect(matchPantryItem({ name: 'Oats', barcode: '09999999999994' }, [sameName, sameCode]))
      .toEqual({ item: sameCode, reason: 'barcode' });
  });

  it('prefers the source id over a barcode and a name match', () => {
    const source = { id: 's', name: 'Different', barcode: '8888888888888' };
    const other = { id: 'o', name: 'Oats', barcode: '9999999999994' };
    expect(matchPantryItem({ sourceIngredientId: 's', name: 'Oats', barcode: '9999999999994' }, [other, source]).item).toBe(source);
  });

  describe('name fallback', () => {
    it('compares trimmed and ignoring case', () => {
      const item = { id: 'a', name: '  Rolled OATS ' };
      expect(matchPantryItem({ name: ' rolled oats' }, [item])).toEqual({ item, reason: 'name' });
    });

    it('matches when neither side has a barcode', () => {
      expect(matchPantryItem({ name: 'oats', barcode: '' }, [{ id: 'a', name: 'Oats' }]).reason).toBe('name');
    });

    it('matches when only one side has a valid barcode', () => {
      expect(matchPantryItem({ name: 'Oats', barcode: '9999999999994' }, [{ id: 'a', name: 'Oats' }]).reason).toBe('name');
      expect(matchPantryItem({ name: 'Oats' }, [{ id: 'a', name: 'Oats', barcode: '8888888888888' }]).reason).toBe('name');
    });

    it('matches when a barcode is not a valid GTIN', () => {
      expect(matchPantryItem({ name: 'Oats', barcode: '123' }, [{ id: 'a', name: 'Oats', barcode: '9999999999994' }]).reason).toBe('name');
      expect(matchPantryItem({ name: 'Oats', barcode: '9999999999994' }, [{ id: 'a', name: 'Oats', barcode: 'junk' }]).reason).toBe('name');
    });

    it('does not match two different valid barcodes', () => {
      expect(matchPantryItem({ name: 'Oats', barcode: '9999999999994' }, [{ id: 'a', name: 'Oats', barcode: '8888888888888' }])).toBeNull();
    });

    it('skips a conflicting item and takes the next one with the name', () => {
      const conflict = { id: 'a', name: 'Oats', barcode: '8888888888888' };
      const free = { id: 'b', name: 'oats' };
      expect(matchPantryItem({ name: 'Oats', barcode: '9999999999994' }, [conflict, free]).item).toBe(free);
    });

    it('never matches a blank name', () => {
      expect(matchPantryItem({ name: '  ' }, [{ id: 'a', name: '' }, { id: 'b', name: ' ' }])).toBeNull();
    });
  });

  it('does not throw on null, missing or non-string fields from older records', () => {
    const items = [null, undefined, { id: 'a', name: null, barcode: null }, { id: 'b', name: 5, barcode: 7 }, { id: 'c' }, 'junk'];
    expect(matchPantryItem({ name: null, barcode: null, sourceIngredientId: null }, items)).toBeNull();
    expect(matchPantryItem({ name: 5, barcode: 7 }, items)).toBeNull();
    expect(matchPantryItem({ name: 'Oats', barcode: '9999999999994' }, items)).toBeNull();
    expect(matchPantryItem(null, null)).toBeNull();
  });
});

describe('rowFieldsForUpdate', () => {
  const item = { id: 'a', name: 'Rice Cakes' };

  it('takes only what a typed row holds', () => {
    const row = { ...blankIngredient(), name: 'rice cakes', caloriesPerServing: 40 };

    expect(rowFieldsForUpdate(row, item)).toStrictEqual({ caloriesPerServing: 40 });
  });

  it.each(['', '   ', null, undefined])('leaves out every field that is %j', (blank) => {
    const row = Object.fromEntries(Object.keys(MEAL_INGREDIENT_DEFAULTS).map((field) => [field, blank]));

    expect(rowFieldsForUpdate(row, item)).toStrictEqual({});
  });

  it('leaves out fields a row saved by an older version lacks', () => {
    expect(rowFieldsForUpdate({ id: 'row-1', servingsUsed: 2 }, item)).toStrictEqual({ servingsUsed: 2 });
  });

  it('keeps 0 as a value', () => {
    expect(rowFieldsForUpdate({ price: 0, fatPerServing: 0 }, item)).toStrictEqual({ fatPerServing: 0, price: 0 });
  });

  it('takes the unit with the serving size', () => {
    expect(rowFieldsForUpdate({ servingSizeQuantity: 2, servingSizeUnit: 'piece' }, item))
      .toStrictEqual({ servingSizeQuantity: 2, servingSizeUnit: 'piece' });
    expect(rowFieldsForUpdate({ servingSizeQuantity: null, servingSizeUnit: 'g' }, item)).toStrictEqual({});
  });

  it('takes a name that differs in more than letter case', () => {
    expect(rowFieldsForUpdate({ name: 'Brown Rice Cakes' }, item)).toStrictEqual({ name: 'Brown Rice Cakes' });
    expect(rowFieldsForUpdate({ name: ' RICE CAKES ' }, item)).toStrictEqual({});
    expect(rowFieldsForUpdate({ name: 'Rice' }, { id: 'b', name: null })).toStrictEqual({ name: 'Rice' });
  });
});

describe('rowBackups', () => {
  it('returns the backups in order', () => {
    const backups = [{ id: 'b', name: 'B' }, { id: 'a', name: 'A' }];
    expect(rowBackups({ backups })).toEqual(backups);
  });

  it('is empty for rows saved before backups existed or with a bad shape', () => {
    expect(rowBackups({})).toEqual([]);
    expect(rowBackups(null)).toEqual([]);
    expect(rowBackups({ backups: null })).toEqual([]);
    expect(rowBackups({ backups: 'x' })).toEqual([]);
    expect(rowBackups({ backups: [null, 'x', { name: 'no id' }, { id: 5 }, { id: 'ok' }] })).toEqual([{ id: 'ok' }]);
  });
});
