import { describe, it, expect } from 'vitest';
import {
  macroTotal,
  calculateIngredientTotals,
  calculateMealServingSize,
  displayText,
  displayServings,
  generateId,
  ingredientCost,
  mealCost,
  mealTotals,
  perServing,
  equivalentServings,
  backupDiffers,
} from '../mealCalc.js';

describe('macroTotal', () => {
  it('multiplies two numbers', () => {
    expect(macroTotal(110, 2.5)).toBe(275);
  });

  it('treats null as zero', () => {
    expect(macroTotal(null, 2)).toBe(0);
    expect(macroTotal(110, null)).toBe(0);
  });

  it('treats a missing field as zero rather than NaN', () => {
    expect(macroTotal(undefined, undefined)).toBe(0);
    expect(Number.isNaN(macroTotal(undefined, 3))).toBe(false);
  });

  it('treats a non-numeric string as zero', () => {
    expect(macroTotal('abc', 2)).toBe(0);
  });
});

describe('calculateIngredientTotals', () => {
  it('totals a complete ingredient', () => {
    const totals = calculateIngredientTotals({
      caloriesPerServing: 100,
      proteinPerServing: 10,
      carbsPerServing: 20,
      fatPerServing: 5,
      servingsUsed: 2,
    });
    expect(totals).toEqual({ calories: 200, protein: 20, carbs: 40, fat: 10 });
  });

  it('returns zeros for an ingredient missing every macro', () => {
    expect(calculateIngredientTotals({})).toEqual({
      calories: 0, protein: 0, carbs: 0, fat: 0,
    });
  });

  it('returns zeros for null input', () => {
    expect(calculateIngredientTotals(null)).toEqual({
      calories: 0, protein: 0, carbs: 0, fat: 0,
    });
  });
});

describe('calculateMealServingSize', () => {
  it('returns null when servingsPerMeal is missing or not positive', () => {
    expect(calculateMealServingSize([], 0)).toBeNull();
    expect(calculateMealServingSize([], null)).toBeNull();
    expect(calculateMealServingSize([], -1)).toBeNull();
  });

  it('returns null when no ingredient carries a quantity', () => {
    expect(calculateMealServingSize([{ name: 'salt' }], 4)).toBeNull();
  });

  it('divides one unit across the servings', () => {
    const result = calculateMealServingSize(
      [{ servingSizeQuantity: 100, servingSizeUnit: 'g', servingsUsed: 4 }],
      4
    );
    expect(result.totals.g).toBe(400);
    expect(result.perServing.g).toBe(100);
    expect(result.hasMultipleUnits).toBe(false);
  });

  it('groups separate units and flags the mix', () => {
    const result = calculateMealServingSize(
      [
        { servingSizeQuantity: 100, servingSizeUnit: 'g', servingsUsed: 2 },
        { servingSizeQuantity: 1, servingSizeUnit: 'cup', servingsUsed: 3 },
      ],
      2
    );
    expect(result.totals).toEqual({ g: 200, cup: 3 });
    expect(result.perServing).toEqual({ g: 100, cup: 1.5 });
    expect(result.hasMultipleUnits).toBe(true);
  });

  it('defaults a missing unit to "serving"', () => {
    const result = calculateMealServingSize(
      [{ servingSizeQuantity: 2, servingsUsed: 1 }],
      1
    );
    expect(result.perServing.serving).toBe(2);
  });

  it('counts a missing servingsUsed as zero', () => {
    const result = calculateMealServingSize(
      [{ servingSizeQuantity: 100, servingSizeUnit: 'g' }],
      2
    );
    expect(result.perServing.g).toBe(0);
  });

  it('returns null for a non-array ingredient list', () => {
    expect(calculateMealServingSize(undefined, 2)).toBeNull();
  });
  describe('with densities', () => {
    const rice = { servingSizeQuantity: 100, servingSizeUnit: 'g', servingsUsed: 2 };
    const milk = { servingSizeQuantity: 1, servingSizeUnit: 'cup', servingsUsed: 1 };

    it('converts a volume amount with a density into grams when the meal has mass', () => {
      const result = calculateMealServingSize([rice, { ...milk, density: 1 }], 2);
      expect(Object.keys(result.perServing)).toEqual(['g']);
      expect(result.perServing.g).toBeCloseTo(218.29, 2);
      expect(result.usesDensity).toBe(true);
      expect(result.hasMultipleUnits).toBe(false);
    });

    it('keeps the old result, with no usesDensity key, when there is no density', () => {
      const result = calculateMealServingSize([rice, milk], 2);
      expect(result).toEqual({
        totals: { g: 200, cup: 1 },
        perServing: { g: 100, cup: 0.5 },
        hasMultipleUnits: true,
      });
      expect('usesDensity' in result).toBe(false);
    });

    it('leaves an all-volume meal in volume even with a density', () => {
      const result = calculateMealServingSize([{ ...milk, density: 1 }], 2);
      expect(result).toEqual({ totals: { cup: 1 }, perServing: { cup: 0.5 }, hasMultipleUnits: false });
      expect('usesDensity' in result).toBe(false);
    });

    it('does not convert with a density that is not a number', () => {
      const result = calculateMealServingSize([rice, { ...milk, density: '1' }], 2);
      expect(result.totals).toEqual({ g: 200, cup: 1 });
      expect('usesDensity' in result).toBe(false);
    });

    it('combines converted volume with another mass unit in g', () => {
      const result = calculateMealServingSize(
        [{ servingSizeQuantity: 2, servingSizeUnit: 'oz', servingsUsed: 1 }, { ...milk, density: 1 }],
        1
      );
      expect(Object.keys(result.totals)).toEqual(['g']);
      expect(result.totals.g).toBeCloseTo(293.29, 2);
      expect(result.usesDensity).toBe(true);
      expect(result.hasMultipleUnits).toBe(false);
    });

    it('combines lb and a cup with a density in g', () => {
      const result = calculateMealServingSize(
        [{ servingSizeQuantity: 1, servingSizeUnit: 'lb', servingsUsed: 1 }, { ...milk, density: 1 }],
        1
      );
      expect(Object.keys(result.perServing)).toEqual(['g']);
      expect(result.perServing.g).toBeCloseTo(690.18, 2);
      expect(result.hasMultipleUnits).toBe(false);
      expect(result.usesDensity).toBe(true);
    });
  });

  describe('combining convertible units', () => {
    const amount = (servingSizeQuantity, servingSizeUnit, servingsUsed = 1) => ({
      servingSizeQuantity, servingSizeUnit, servingsUsed,
    });

    it('sums g and oz in g', () => {
      const result = calculateMealServingSize([amount(100, 'g'), amount(1, 'oz')], 1);
      expect(Object.keys(result.perServing)).toEqual(['g']);
      expect(result.perServing.g).toBeCloseTo(128.35, 2);
      expect(result.hasMultipleUnits).toBe(false);
      expect('usesDensity' in result).toBe(false);
    });

    it('sums cup and tbsp in ml', () => {
      const result = calculateMealServingSize([amount(1, 'cup'), amount(2, 'tbsp')], 2);
      expect(Object.keys(result.perServing)).toEqual(['ml']);
      expect(result.perServing.ml).toBeCloseTo(133.08, 2);
      expect(result.hasMultipleUnits).toBe(false);
    });

    it('keeps an all-oz meal in oz', () => {
      const result = calculateMealServingSize([amount(1, 'oz'), amount(1, 'oz')], 1);
      expect(result).toEqual({ totals: { oz: 2 }, perServing: { oz: 2 }, hasMultipleUnits: false });
    });

    it('keeps an all-g meal exactly as before', () => {
      const result = calculateMealServingSize([amount(100, 'g', 4)], 4);
      expect(result).toEqual({ totals: { g: 400 }, perServing: { g: 100 }, hasMultipleUnits: false });
    });

    it('keeps an all-cup meal in cups', () => {
      const result = calculateMealServingSize([amount(1, 'cup'), amount(0.5, 'cup')], 1);
      expect(result).toEqual({ totals: { cup: 1.5 }, perServing: { cup: 1.5 }, hasMultipleUnits: false });
    });

    it('keeps g and cup separate without a density', () => {
      const result = calculateMealServingSize([amount(100, 'g', 2), amount(1, 'cup')], 2);
      expect(result).toEqual({
        totals: { g: 200, cup: 1 },
        perServing: { g: 100, cup: 0.5 },
        hasMultipleUnits: true,
      });
    });

    it('orders groups by their first ingredient', () => {
      const result = calculateMealServingSize(
        [amount(1, 'tbsp'), amount(1, 'oz'), amount(1, 'cup'), amount(10, 'g')],
        1
      );
      expect(Object.keys(result.perServing)).toEqual(['ml', 'g']);
      expect(result.hasMultipleUnits).toBe(true);
    });

    it('never merges count units with each other or with mass', () => {
      const result = calculateMealServingSize(
        [amount(1, 'slice'), amount(2, 'piece'), amount(1, 'item'), amount(1, undefined), amount(100, 'g'), amount(1, 'oz')],
        1
      );
      expect(Object.keys(result.totals)).toEqual(['slice', 'piece', 'item', 'serving', 'g']);
      expect(result.totals.serving).toBe(1);
      expect(result.totals.g).toBeCloseTo(128.35, 2);
      expect(result.hasMultipleUnits).toBe(true);
    });

    it('keeps an unknown stored unit in its own group', () => {
      const result = calculateMealServingSize([amount(1, 'cups'), amount(1, 'cup'), amount(2, 'tbsp')], 1);
      expect(Object.keys(result.totals)).toEqual(['cups', 'ml']);
      expect(result.totals.cups).toBe(1);
      expect(result.totals.ml).toBeCloseTo(266.16, 2);
      expect(result.hasMultipleUnits).toBe(true);
    });
  });
});

describe('displayText', () => {
  it('passes a non-blank string', () => {
    expect(displayText('weeknight')).toBe('weeknight');
  });

  it('rejects values React cannot render or that show nothing', () => {
    for (const value of [{ x: 1 }, ['a'], null, undefined, '', '   ', 0, 4, NaN]) {
      expect(displayText(value)).toBeNull();
    }
  });
});

describe('displayServings', () => {
  it('passes finite numbers, including 0', () => {
    expect(displayServings(0)).toBe(0);
    expect(displayServings(4)).toBe(4);
  });

  it('passes a non-blank string', () => {
    expect(displayServings('2')).toBe('2');
  });

  it('rejects objects, arrays, empty and non-finite values', () => {
    for (const value of [{ y: 2 }, [2], null, undefined, '', NaN, Infinity, -Infinity]) {
      expect(displayServings(value)).toBeNull();
    }
  });
});

describe('ingredientCost', () => {
  it('charges nothing for no servings used when servings per container is known', () => {
    const item = { price: 10, servingsPerContainer: 20 };
    expect(ingredientCost(item)).toBe(0);
    for (const servingsUsed of [0, null, '', undefined, 'abc']) {
      expect(ingredientCost({ ...item, servingsUsed })).toBe(0);
    }
  });

  it('prorates the price by the fraction of the container used', () => {
    expect(ingredientCost({ price: 10, servingsPerContainer: 4, servingsUsed: 1 })).toBe(2.5);
  });

  it('charges the full price without a servings per container', () => {
    expect(ingredientCost({ price: 10, servingsUsed: 3 })).toBe(10);
    for (const servingsPerContainer of [null, 0, -2, '', 'abc']) {
      expect(ingredientCost({ price: 10, servingsPerContainer, servingsUsed: 3 })).toBe(10);
    }
  });

  it('charges nothing without a positive price', () => {
    for (const price of [undefined, null, 0, -1, 'abc']) {
      expect(ingredientCost({ price, servingsPerContainer: 4, servingsUsed: 1 })).toBe(0);
    }
    expect(ingredientCost(undefined)).toBe(0);
  });

  it('matches the card examples', () => {
    expect(ingredientCost({ price: 6, servingsPerContainer: 4, servingsUsed: 2 })).toBe(3);
    expect(ingredientCost({ price: 5 })).toBe(5);
    expect(ingredientCost({})).toBe(0);
  });
});

describe('mealCost', () => {
  it('returns 0 for a missing, non-array or empty list', () => {
    for (const value of [undefined, null, 'abc', {}, []]) {
      expect(mealCost(value)).toBe(0);
    }
  });

  it('sums ingredientCost over the list', () => {
    expect(mealCost([
      { price: 6, servingsPerContainer: 4, servingsUsed: 2 },
      { price: 5 },
      { price: 10, servingsPerContainer: 20, servingsUsed: 0 },
      {},
    ])).toBe(8);
  });
});

describe('mealTotals', () => {
  const zeros = { calories: 0, protein: 0, carbs: 0, fat: 0 };

  it('returns zeros for a missing, non-array or empty list', () => {
    for (const value of [undefined, null, 'abc', {}, []]) {
      expect(mealTotals(value)).toEqual(zeros);
    }
  });

  it('sums the four macros over the list', () => {
    expect(mealTotals([
      { caloriesPerServing: 200, proteinPerServing: 10, carbsPerServing: 20, fatPerServing: 5, servingsUsed: 2 },
      { caloriesPerServing: 100, proteinPerServing: 3, carbsPerServing: 1, fatPerServing: 2, servingsUsed: 1 },
    ])).toEqual({ calories: 500, protein: 23, carbs: 41, fat: 12 });
  });

  it('counts missing fields on old records as zero', () => {
    expect(mealTotals([{ caloriesPerServing: 200 }, { servingsUsed: 2 }, null])).toEqual(zeros);
  });
});

describe('perServing', () => {
  it('divides a number by the servings', () => {
    expect(perServing(10, 2)).toBe(5);
    expect(perServing(10, '4')).toBe(2.5);
  });

  it('divides by 1 when servings are missing, zero, negative or not a number', () => {
    for (const servings of [0, null, undefined, -2, 'abc', '', NaN, Infinity]) {
      expect(perServing(10, servings)).toBe(10);
    }
  });

  it('divides each value of an object into a new object', () => {
    expect(perServing({ calories: 300 }, 3)).toEqual({ calories: 100 });
    const totals = { calories: 400, protein: 20, carbs: 0, fat: 8 };
    const result = perServing(totals, 2);
    expect(result).toEqual({ calories: 200, protein: 10, carbs: 0, fat: 4 });
    expect(result).not.toBe(totals);
    expect(totals.calories).toBe(400);
  });
});

describe('generateId', () => {
  it('returns a non-empty string', () => {
    expect(typeof generateId()).toBe('string');
    expect(generateId().length).toBeGreaterThan(0);
  });

  it('does not collide across many rapid calls', () => {
    const ids = new Set(Array.from({ length: 1000 }, generateId));
    expect(ids.size).toBe(1000);
  });
});

describe('equivalentServings', () => {
  it('converts grams into ounces', () => {
    const primary = { servingSizeQuantity: 100, servingSizeUnit: 'g' };
    const backup = { servingSizeQuantity: 1, servingSizeUnit: 'oz' };
    expect(equivalentServings(primary, backup, 2)).toBeCloseTo(7.05, 2);
  });

  it('converts cups into grams with the primary density', () => {
    const primary = { servingSizeQuantity: 1, servingSizeUnit: 'cup', density: 0.5 };
    const backup = { servingSizeQuantity: 100, servingSizeUnit: 'g' };
    expect(equivalentServings(primary, backup, 1)).toBeCloseTo(1.18, 2);
  });

  it('prefers the backup density over the primary density', () => {
    const primary = { servingSizeQuantity: 1, servingSizeUnit: 'cup', density: 0.5 };
    const backup = { servingSizeQuantity: 100, servingSizeUnit: 'g', density: 1 };
    expect(equivalentServings(primary, backup, 1)).toBeCloseTo(2.366, 3);
  });

  it('divides by the backup size for the same unit, including pieces', () => {
    expect(equivalentServings(
      { servingSizeQuantity: 2, servingSizeUnit: 'piece' },
      { servingSizeQuantity: 4, servingSizeUnit: 'piece' },
      3,
    )).toBe(1.5);
  });

  it('keeps the servings count when the units cannot convert', () => {
    const backup = { servingSizeQuantity: 100, servingSizeUnit: 'g' };
    expect(equivalentServings({ servingSizeQuantity: 1, servingSizeUnit: 'piece' }, backup, 3)).toBe(3);
    expect(equivalentServings({ servingSizeQuantity: 1, servingSizeUnit: 'cup' }, backup, 2)).toBe(2);
    expect(equivalentServings({ servingSizeQuantity: 1, servingSizeUnit: 'bogus' }, backup, 2)).toBe(2);
  });

  it('keeps the servings count when a serving size is missing or not positive', () => {
    const sized = { servingSizeQuantity: 100, servingSizeUnit: 'g' };
    for (const quantity of [undefined, null, 0, -5, 'abc']) {
      const unsized = { servingSizeQuantity: quantity, servingSizeUnit: 'g' };
      expect(equivalentServings(unsized, sized, 2)).toBe(2);
      expect(equivalentServings(sized, unsized, 2)).toBe(2);
    }
    expect(equivalentServings(null, sized, 2)).toBe(2);
    expect(equivalentServings(sized, undefined, 2)).toBe(2);
  });

  it('accepts string numbers and treats a bad servings count as 0', () => {
    const primary = { servingSizeQuantity: '100', servingSizeUnit: 'g' };
    const backup = { servingSizeQuantity: '50', servingSizeUnit: 'g' };
    expect(equivalentServings(primary, backup, '2')).toBe(4);
    expect(equivalentServings({ servingSizeUnit: 'g' }, backup, 'abc')).toBe(0);
    expect(equivalentServings(primary, backup, undefined)).toBe(0);
  });
});

describe('backupDiffers', () => {
  const size = { servingSizeQuantity: 40, servingSizeUnit: 'g' };
  const item = (fields) => ({ ...size, ...fields });

  it('is true when calories differ by 20% and at least 5 kcal', () => {
    expect(backupDiffers(item({ caloriesPerServing: 150 }), item({ caloriesPerServing: 180 }), 1)).toBe(true);
  });

  it('is false when calories differ by under 20%', () => {
    expect(backupDiffers(item({ caloriesPerServing: 150 }), item({ caloriesPerServing: 170 }), 1)).toBe(false);
  });

  it('is false when the gap is under 5 g even if it is over 20%', () => {
    expect(backupDiffers(item({ fatPerServing: 2 }), item({ fatPerServing: 3 }), 1)).toBe(false);
  });

  it('counts missing primary values as 0', () => {
    expect(backupDiffers(item({}), item({ proteinPerServing: 10 }), 1)).toBe(true);
  });

  it('is false for the same values and for a lower backup within the threshold', () => {
    const oats = item({ caloriesPerServing: 150, proteinPerServing: 5, carbsPerServing: 27, fatPerServing: 3 });
    expect(backupDiffers(oats, { ...oats }, 2)).toBe(false);
    expect(backupDiffers(oats, item({ caloriesPerServing: 155, proteinPerServing: 5, carbsPerServing: 27, fatPerServing: 3 }), 1)).toBe(false);
  });

  it('flags a much lower backup too', () => {
    expect(backupDiffers(item({ caloriesPerServing: 300 }), item({ caloriesPerServing: 150 }), 1)).toBe(true);
  });

  it('scales both by the amount used', () => {
    // 100 vs 115 kcal is 15% at 1 serving and at 4 servings.
    expect(backupDiffers(item({ caloriesPerServing: 100 }), item({ caloriesPerServing: 115 }), 4)).toBe(false);
    // 10 vs 13 g protein: 3 g at 1 serving (under 5), 6 g at 2 servings.
    expect(backupDiffers(item({ proteinPerServing: 10 }), item({ proteinPerServing: 13 }), 1)).toBe(false);
    expect(backupDiffers(item({ proteinPerServing: 10 }), item({ proteinPerServing: 13 }), 2)).toBe(true);
  });

  it('compares the same amount across units', () => {
    // 1 oz backup serving is 28.35 g; 2 servings of 28.35 g primary = 2 oz backup servings.
    const primary = { servingSizeQuantity: 28.349523125, servingSizeUnit: 'g', caloriesPerServing: 100 };
    const sameBackup = { servingSizeQuantity: 1, servingSizeUnit: 'oz', caloriesPerServing: 100 };
    expect(backupDiffers(primary, sameBackup, 2)).toBe(false);
    // A 2 oz serving with the same calories per serving has half the calories per gram.
    const halfBackup = { servingSizeQuantity: 2, servingSizeUnit: 'oz', caloriesPerServing: 100 };
    expect(backupDiffers(primary, halfBackup, 2)).toBe(true);
  });

  it('is false when nothing is used', () => {
    expect(backupDiffers(item({ caloriesPerServing: 150 }), item({ caloriesPerServing: 300 }), 0)).toBe(false);
    expect(backupDiffers(item({ caloriesPerServing: 150 }), item({ caloriesPerServing: 300 }), null)).toBe(false);
  });
});
