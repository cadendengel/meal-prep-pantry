import { describe, it, expect } from 'vitest';
import {
  macroTotal,
  calculateIngredientTotals,
  calculateMealServingSize,
  isSafeHttpUrl,
  displayText,
  displayServings,
  generateId,
  ingredientCost,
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

    it('puts converted volume into g, leaving another mass unit separate', () => {
      const result = calculateMealServingSize(
        [{ servingSizeQuantity: 2, servingSizeUnit: 'oz', servingsUsed: 1 }, { ...milk, density: 1 }],
        1
      );
      expect(Object.keys(result.totals)).toEqual(['oz', 'g']);
      expect(result.totals.g).toBeCloseTo(236.59, 2);
      expect(result.usesDensity).toBe(true);
      expect(result.hasMultipleUnits).toBe(true);
    });
  });
});

describe('isSafeHttpUrl', () => {
  it('accepts http and https', () => {
    expect(isSafeHttpUrl('http://example.com')).toBe(true);
    expect(isSafeHttpUrl('https://example.com/a?b=c')).toBe(true);
  });

  it('rejects javascript and data URLs', () => {
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,x')).toBe(false);
  });

  it('rejects a scheme with no host', () => {
    expect(isSafeHttpUrl('https:')).toBe(false);
  });

  it('rejects empty and non-string input', () => {
    expect(isSafeHttpUrl('')).toBe(false);
    expect(isSafeHttpUrl(null)).toBe(false);
    expect(isSafeHttpUrl(undefined)).toBe(false);
  });

  it('rejects a bare domain with no scheme', () => {
    expect(isSafeHttpUrl('example.com')).toBe(false);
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
