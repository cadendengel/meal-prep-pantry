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
    expect(row).toBe('M,1,Rice,,,1,0.0,0.0,0.0,0.0,,,');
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
  notes: 'say "hi"',
};

describe('pantryToCsv', () => {
  const HEADER = 'Name,Brand,Barcode,Serving Size,Serving Unit,Servings Per Container,'
    + 'Calories,Protein (g),Carbs (g),Fat (g),Price,Cup Weight (g),Store URL,Notes';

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
      `"Oats, rolled",Acme,012345,40,g,12,150,5,27,3,4.99,${cupWeight},https://heb.com/o,"say ""hi"""`
    );
  });

  it('writes stored per-serving macros without multiplying', () => {
    const row = pantryToCsv([{ ...pantryItem, servingsPerContainer: 4 }]).split('\n')[1];
    expect(row).toContain(',150,5,27,3,');
  });

  it('exports an old-shaped item with blank cells', () => {
    const csv = pantryToCsv([{ name: 'Rice', servingSizeUnit: 'g' }]);
    expect(csv.split('\n')[1]).toBe('Rice,,,,g,,,,,,,,,');
    expect(csv).not.toMatch(/null|undefined|NaN/);
  });

  it('exports an item whose optional fields are all null with blank cells', () => {
    const csv = pantryToCsv([{
      name: 'Rice', brand: null, barcode: null, servingSizeQuantity: null, servingSizeUnit: null,
      servingsPerContainer: null, caloriesPerServing: null, proteinPerServing: null,
      carbsPerServing: null, fatPerServing: null, price: null, density: null,
      productUrl: null, notes: null,
    }]);
    expect(csv.split('\n')[1]).toBe('Rice,,,,,,,,,,,,,');
    expect(csv).not.toMatch(/null|undefined|NaN/);
  });

  it('writes NaN numbers as blank cells', () => {
    const row = pantryToCsv([{ name: 'X', price: NaN, caloriesPerServing: NaN }]).split('\n')[1];
    expect(row).toBe('X,,,,,,,,,,,,,');
  });

  it('leaves the cup weight blank without a usable density', () => {
    for (const density of [undefined, null, 0, -1, 'abc', '', NaN]) {
      const cells = pantryToCsv([{ name: 'X', density }]).split('\n')[1].split(',');
      expect(cells[11]).toBe('');
    }
  });

  it('rounds the cup weight to one decimal', () => {
    const cells = pantryToCsv([{ name: 'X', density: 0.5 }]).split('\n')[1].split(',');
    expect(cells[11]).toBe(String(Math.round(0.5 * ML_PER_CUP * 10) / 10));
  });

  it('skips entries that are not objects', () => {
    expect(pantryToCsv([null, 'x', { name: 'A' }]).split('\n')).toHaveLength(2);
  });

  it('applies the same formula prefix as mealsToCsv', () => {
    expect(pantryToCsv([{ name: '=1+1' }]).split('\n')[1].startsWith("'=1+1,")).toBe(true);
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

  it('keeps an old-shaped pantry item as stored', () => {
    const parsed = JSON.parse(mealsToJson([], [{ name: 'Rice', servingSizeUnit: 'g' }]));
    expect(parsed.pantry).toEqual([{ name: 'Rice', servingSizeUnit: 'g' }]);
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
