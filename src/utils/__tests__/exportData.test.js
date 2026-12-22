import { describe, it, expect } from 'vitest';
import { mealsToCsv, mealsToJson, pantryToCsv, datedFilename } from '../exportData.js';
import { ML_PER_CUP } from '../units.js';

const meal = {
  name: 'Bowl, Big',
  servingsPerMeal: 4,
  notes: 'weeknight',
  userId: 'should-not-appear',
  ingredients: [
    { name: 'Rice "jasmine"', servingSizeQuantity: 100, servingSizeUnit: 'g', servingsUsed: 2,
      caloriesPerServing: 130, proteinPerServing: 2.7, carbsPerServing: 28, fatPerServing: 0.3,
      price: 3.5, productUrl: 'https://heb.com/r', notes: '' },
  ],
};

describe('mealsToCsv', () => {
  it('writes a header row', () => {
    expect(mealsToCsv([]).split('\n')[0]).toContain('Meal,Servings Per Meal,Ingredient');
  });

  it('quotes a field containing a comma', () => {
    expect(mealsToCsv([meal])).toContain('"Bowl, Big"');
  });

  it('doubles inner quotes', () => {
    expect(mealsToCsv([meal])).toContain('"Rice ""jasmine"""');
  });

  it('quotes a field containing a newline', () => {
    const withNewline = { ...meal, ingredients: [{ name: 'Line\nbreak', servingsUsed: 1 }] };
    expect(mealsToCsv([withNewline])).toContain('"Line\nbreak"');
  });

  it('multiplies macros by servings used', () => {
    const row = mealsToCsv([meal]).split('\n')[1];
    expect(row).toContain('260.0');
  });

  it('emits a placeholder row for a meal with no ingredients', () => {
    const csv = mealsToCsv([{ name: 'Empty', servingsPerMeal: 1, ingredients: [] }]);
    expect(csv).toContain('(no ingredients)');
  });

  it('tolerates a missing ingredients array', () => {
    expect(() => mealsToCsv([{ name: 'X', servingsPerMeal: 1 }])).not.toThrow();
  });
});

describe('mealsToCsv formula escaping', () => {
  const rowFor = (mealOverrides = {}, ingredientOverrides = {}) =>
    mealsToCsv([{
      name: 'M',
      servingsPerMeal: 1,
      ingredients: [{ name: 'I', servingsUsed: 1, ...ingredientOverrides }],
      ...mealOverrides,
    }]).split('\n')[1];

  it('prefixes a meal name and an ingredient name that look like formulas', () => {
    const row = mealsToCsv([{
      name: '=HYPERLINK("http://x")',
      servingsPerMeal: 1,
      ingredients: [{ name: '@SUM(1+1)', servingsUsed: 1 }],
    }]).split('\n')[1];
    expect(row.startsWith(`"'=HYPERLINK(""http://x"")",1,'@SUM(1+1),`)).toBe(true);
  });

  it('prefixes cells starting with + or -', () => {
    expect(rowFor({}, { name: '+1+2' })).toContain(",'+1+2,");
    expect(rowFor({}, { name: '-2+3' })).toContain(",'-2+3,");
  });

  it('prefixes a cell starting with a tab', () => {
    expect(rowFor({}, { name: '\tx' })).toContain(",'\tx,");
  });

  it('prefixes and quotes a cell starting with a carriage return', () => {
    expect(rowFor({}, { name: '\rx' })).toContain(`,"'\rx",`);
  });

  it('prefixes notes starting with =', () => {
    expect(rowFor({}, { notes: '=1' }).endsWith(",'=1")).toBe(true);
  });

  it('prefixes a meal note on a meal with no ingredients', () => {
    const csv = mealsToCsv([{ name: 'E', servingsPerMeal: 1, ingredients: [], notes: '=1' }]);
    expect(csv.endsWith(",'=1")).toBe(true);
  });

  it('leaves plain numbers unchanged', () => {
    const row = rowFor({}, { caloriesPerServing: -10, price: -3.5, servingSizeQuantity: -2 });
    expect(row).toContain(',-10.0,');
    expect(row).toContain(',-3.5,');
    expect(row).not.toContain("'-");
  });

  it('keeps empty cells empty and other cells unchanged', () => {
    const row = rowFor({}, { name: 'Rice' });
    expect(row).toBe('M,1,Rice,,,,,1,0.0,0.0,0.0,0.0,,,,');
  });
});

describe('mealsToCsv item ids', () => {
  const cellsFor = (ingredient) => {
    const csv = mealsToCsv([{ name: 'M', servingsPerMeal: 1, ingredients: [{ name: 'I', servingsUsed: 1, ...ingredient }] }]);
    const [header, row] = csv.split('\n');
    return { header: header.split(','), row: row.split(',') };
  };

  it('puts Item ID and Backup Item IDs right after Ingredient', () => {
    const { header } = cellsFor({});
    expect(header.slice(2, 5)).toEqual(['Ingredient', 'Item ID', 'Backup Item IDs']);
  });

  it('writes the item id and the backup ids joined with ; in order', () => {
    const { row } = cellsFor({ itemId: 'I1', backupItemIds: ['B1', 'B2'] });
    expect(row.slice(2, 5)).toEqual(['I', 'I1', 'B1;B2']);
  });

  it('leaves both cells blank when the row has neither', () => {
    const { row } = cellsFor({});
    expect(row.slice(3, 5)).toEqual(['', '']);
  });

  it('leaves the cells blank for values of the wrong type', () => {
    for (const bad of [5, {}, null, ['I1']]) {
      expect(cellsFor({ itemId: bad }).row[3]).toBe('');
    }
    for (const bad of ['x', 5, {}, null]) {
      expect(cellsFor({ backupItemIds: bad }).row[4]).toBe('');
    }
  });

  it('skips non-string backup entries', () => {
    expect(cellsFor({ backupItemIds: [1, null] }).row[4]).toBe('');
    expect(cellsFor({ backupItemIds: ['B1', null, 2, 'B3'] }).row[4]).toBe('B1;B3');
  });

  it('keeps the blank cells aligned on a meal with no ingredients', () => {
    const csv = mealsToCsv([{ name: 'Empty', servingsPerMeal: 1, ingredients: [], notes: 'n' }]);
    const row = csv.split('\n');
    expect(row[0].split(',')).toHaveLength(row[1].split(',').length);
  });

  it('writes the stored store after the Store URL, blank when the row has none', () => {
    const { header, row } = cellsFor({ productUrl: 'https://heb.com/r', store: 'Costco', notes: 'n' });
    expect(header.slice(-3)).toEqual(['Store URL', 'Store', 'Notes']);
    expect(row.slice(-3)).toEqual(['https://heb.com/r', 'Costco', 'n']);
    expect(cellsFor({ productUrl: 'https://heb.com/r' }).row.slice(-3)).toEqual(['https://heb.com/r', '', '']);
  });

  it('still prefixes an id that looks like a formula', () => {
    expect(cellsFor({ itemId: '=1+1', backupItemIds: ['@x'] }).row.slice(3, 5)).toEqual(["'=1+1", "'@x"]);
  });
});

describe('mealsToJson', () => {
  it('includes a count and a timestamp', () => {
    const parsed = JSON.parse(mealsToJson([meal]));
    expect(parsed.mealCount).toBe(1);
    expect(typeof parsed.exportedAt).toBe('string');
  });

  it('strips the internal userId', () => {
    const parsed = JSON.parse(mealsToJson([meal]));
    expect(parsed.meals[0]).not.toHaveProperty('userId');
    expect(parsed.meals[0].name).toBe('Bowl, Big');
  });
});

const pantryItem = {
  id: 'p1',
  userId: 'owner-1',
  name: 'Oats, rolled',
  brand: 'Acme',
  barcode: '012345',
  packageSize: '18 oz',
  servingSizeQuantity: 40,
  servingSizeUnit: 'g',
  servingsPerContainer: 12,
  caloriesPerServing: 150,
  proteinPerServing: 5,
  carbsPerServing: 27,
  fatPerServing: 3,
  price: 4.99,
  density: 0.36,
  productUrl: 'https://heb.com/o',
  store: 'Costco',
  notes: 'say "hi"',
};

describe('pantryToCsv', () => {
  const HEADER = 'ID,Name,Brand,Barcode,Package size,Serving Size,Serving Unit,Servings Per Container,'
    + 'Calories,Protein (g),Carbs (g),Fat (g),Price,Cup Weight (g),Store URL,Store,Notes';

  it('writes only the header row for an empty list', () => {
    expect(pantryToCsv([])).toBe(HEADER);
  });

  it('treats a non-array as an empty list', () => {
    for (const bad of [undefined, null, 'x', {}, 5]) {
      expect(pantryToCsv(bad)).toBe(HEADER);
    }
  });

  it('writes a full item as one row of typed values', () => {
    const lines = pantryToCsv([pantryItem]).split('\n');
    expect(lines).toHaveLength(2);
    const cupWeight = Math.round(0.36 * ML_PER_CUP * 10) / 10;
    expect(lines[1]).toBe(
      `p1,"Oats, rolled",Acme,012345,18 oz,40,g,12,150,5,27,3,4.99,${cupWeight},https://heb.com/o,Costco,"say ""hi"""`
    );
  });

  it('leaves the package size blank for an item saved without one', () => {
    const cells = pantryToCsv([{ name: 'X' }]).split('\n')[1].split(',');
    expect(cells[4]).toBe('');
    expect(pantryToCsv([{ name: 'X', packageSize: '18 oz' }]).split('\n')[1].split(',')[4]).toBe('18 oz');
  });

  it('writes stored per-serving macros without multiplying', () => {
    const row = pantryToCsv([{ ...pantryItem, servingsPerContainer: 4 }]).split('\n')[1];
    expect(row).toContain(',150,5,27,3,');
  });

  it('exports an old-shaped item with blank cells', () => {
    const csv = pantryToCsv([{ name: 'Rice', servingSizeUnit: 'g' }]);
    expect(csv.split('\n')[1]).toBe(',Rice,,,,,g,,,,,,,,,,');
    expect(csv).not.toMatch(/null|undefined|NaN/);
  });

  it('exports an item whose optional fields are all null with blank cells', () => {
    const csv = pantryToCsv([{
      name: 'Rice', brand: null, barcode: null, servingSizeQuantity: null, servingSizeUnit: null,
      servingsPerContainer: null, caloriesPerServing: null, proteinPerServing: null,
      carbsPerServing: null, fatPerServing: null, price: null, density: null,
      productUrl: null, notes: null,
    }]);
    expect(csv.split('\n')[1]).toBe(',Rice,,,,,,,,,,,,,,,');
    expect(csv).not.toMatch(/null|undefined|NaN/);
  });

  it('writes NaN numbers as blank cells', () => {
    const row = pantryToCsv([{ name: 'X', price: NaN, caloriesPerServing: NaN }]).split('\n')[1];
    expect(row).toBe(',X,,,,,,,,,,,,,,,');
  });

  it('leaves the cup weight blank without a usable density', () => {
    for (const density of [undefined, null, 0, -1, 'abc', '', NaN]) {
      const cells = pantryToCsv([{ name: 'X', density }]).split('\n')[1].split(',');
      expect(cells[13]).toBe('');
    }
  });

  it('rounds the cup weight to one decimal', () => {
    const cells = pantryToCsv([{ name: 'X', density: 0.5 }]).split('\n')[1].split(',');
    expect(cells[13]).toBe(String(Math.round(0.5 * ML_PER_CUP * 10) / 10));
  });

  it('skips entries that are not objects', () => {
    expect(pantryToCsv([null, 'x', { name: 'A' }]).split('\n')).toHaveLength(2);
  });

  it('applies the same formula prefix as mealsToCsv', () => {
    expect(pantryToCsv([{ name: '=1+1' }]).split('\n')[1].startsWith(",'=1+1,")).toBe(true);
  });
});

describe('mealsToJson with pantry', () => {
  it('carries the pantry without owner ids and keeps id', () => {
    const parsed = JSON.parse(mealsToJson([meal], [pantryItem]));
    expect(parsed.mealCount).toBe(1);
    expect(parsed.pantryCount).toBe(1);
    expect(parsed.pantry[0].name).toBe('Oats, rolled');
    expect(parsed.pantry[0].id).toBe('p1');
    expect(parsed.pantry[0].density).toBe(0.36);
    expect(parsed.pantry[0]).not.toHaveProperty('userId');
    expect(parsed.meals[0]).not.toHaveProperty('userId');
  });

  it('lists the same items under items, with itemCount, next to pantry', () => {
    const parsed = JSON.parse(mealsToJson([meal], [pantryItem, { id: 'p2', userId: 'o', name: 'Rice' }]));
    expect(parsed.itemCount).toBe(2);
    expect(parsed.pantryCount).toBe(2);
    expect(parsed.items).toHaveLength(parsed.pantry.length);
    expect(parsed.items).toEqual(parsed.pantry);
    expect(parsed.items.map((i) => i.id)).toEqual(['p1', 'p2']);
    for (const item of parsed.items) expect(item).not.toHaveProperty('userId');
  });

  it('has an empty items list and itemCount 0 without a pantry', () => {
    for (const bad of [undefined, null, 'x']) {
      const parsed = JSON.parse(mealsToJson([meal], bad));
      expect(parsed.itemCount).toBe(0);
      expect(parsed.items).toEqual([]);
    }
  });

  it('keeps itemId and backupItemIds on meal rows and drops backups and itemMissing', () => {
    const withIds = {
      name: 'M',
      ingredients: [
        { name: 'A', itemId: 'I1', backupItemIds: ['B1'], backups: [{ id: 'B1' }], itemMissing: true },
        { name: 'B' },
      ],
    };
    const rows = JSON.parse(mealsToJson([withIds])).meals[0].ingredients;
    expect(rows[0]).toEqual({ name: 'A', itemId: 'I1', backupItemIds: ['B1'] });
    expect(rows[1]).toEqual({ name: 'B' });
  });

  it('exports a meal without an ingredients array and rows of odd shape without error', () => {
    const parsed = JSON.parse(mealsToJson([{ name: 'X' }, { name: 'Y', ingredients: [null, 'z'] }]));
    expect(parsed.meals[0]).toEqual({ name: 'X' });
    expect(parsed.meals[1].ingredients).toEqual([null, 'z']);
  });

  it('keeps an old-shaped pantry item as stored', () => {
    const parsed = JSON.parse(mealsToJson([], [{ name: 'Rice', servingSizeUnit: 'g' }]));
    expect(parsed.pantry).toEqual([{ name: 'Rice', servingSizeUnit: 'g' }]);
  });

  it('includes each item\'s price history as stored, and leaves the CSV without it', () => {
    const priceHistory = [
      { store: 'Kroger', price: 3.49, date: '2026-12-21' },
      { store: '', price: 1.99, date: '2026-12-22' },
    ];
    const withHistory = { ...pantryItem, priceHistory };
    const parsed = JSON.parse(mealsToJson([], [withHistory]));
    expect(parsed.items[0].priceHistory).toEqual(priceHistory);
    expect(parsed.pantry[0].priceHistory).toEqual(priceHistory);
    expect(pantryToCsv([withHistory])).toBe(pantryToCsv([pantryItem]));
  });

  it('works with one argument', () => {
    const parsed = JSON.parse(mealsToJson([meal]));
    expect(parsed.mealCount).toBe(1);
    expect(parsed.pantryCount).toBe(0);
    expect(parsed.pantry).toEqual([]);
  });

  it('treats an undefined, null or non-array pantry as empty', () => {
    for (const bad of [undefined, null, 'x', {}]) {
      const parsed = JSON.parse(mealsToJson([meal], bad));
      expect(parsed.pantryCount).toBe(0);
      expect(parsed.pantry).toEqual([]);
    }
  });
});

describe('datedFilename', () => {
  it('appends an ISO date and the extension', () => {
    expect(datedFilename('meals', 'csv')).toMatch(/^meals-\d{4}-\d{2}-\d{2}\.csv$/);
  });
});
