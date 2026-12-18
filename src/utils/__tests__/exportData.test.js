import { describe, it, expect } from 'vitest';
import { mealsToCsv, mealsToJson, datedFilename } from '../exportData.js';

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

describe('datedFilename', () => {
  it('appends an ISO date and the extension', () => {
    expect(datedFilename('meals', 'csv')).toMatch(/^meals-\d{4}-\d{2}-\d{2}\.csv$/);
  });
});
