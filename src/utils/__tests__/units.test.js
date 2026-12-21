import { describe, it, expect } from 'vitest';
import {
  convert, canConvert, dimensionOf, isCountUnit, toBase, systemOf,
  pickDisplayUnit, sumQuantities, formatQuantity, listUnits, MASS, VOLUME,
  isValidDensity, densityFromServing, servingAmounts, ML_PER_CUP, knownUnit,
  parseServingSize, hasDensity, cupWeightFromDensity,
} from '../units.js';

describe('ML_PER_CUP', () => {
  it('is the cup factor', () => {
    expect(ML_PER_CUP).toBe(236.5882365);
    expect(convert(1, 'cup', 'ml')).toBe(ML_PER_CUP);
  });
});

describe('dimensions', () => {
  it('groups mass units together', () => {
    expect(dimensionOf('g')).toBe(MASS);
    expect(dimensionOf('oz')).toBe(MASS);
    expect(dimensionOf('lb')).toBe(MASS);
  });

  it('groups volume units together', () => {
    for (const unit of ['ml', 'l', 'cup', 'tbsp', 'tsp']) {
      expect(dimensionOf(unit)).toBe(VOLUME);
    }
  });

  it('gives each count unit its own dimension', () => {
    expect(dimensionOf('slice')).not.toBe(dimensionOf('piece'));
    expect(isCountUnit('serving')).toBe(true);
    expect(isCountUnit('g')).toBe(false);
  });

  it('returns null for an unknown unit', () => {
    expect(dimensionOf('furlong')).toBeNull();
  });

  it('lists the units the UI offers', () => {
    expect(listUnits()).toContain('g');
    expect(listUnits()).toContain('cup');
  });
});

describe('convert', () => {
  it('converts within mass', () => {
    expect(convert(1, 'lb', 'g')).toBeCloseTo(453.59237, 5);
    expect(convert(16, 'oz', 'lb')).toBeCloseTo(1, 10);
    expect(convert(1000, 'g', 'g')).toBe(1000);
  });

  it('converts within volume', () => {
    expect(convert(1, 'l', 'ml')).toBe(1000);
    expect(convert(1, 'cup', 'tbsp')).toBeCloseTo(16, 6);
    expect(convert(3, 'tsp', 'tbsp')).toBeCloseTo(1, 6);
  });

  it('refuses to cross dimensions', () => {
    expect(convert(1, 'g', 'ml')).toBeNull();
    expect(convert(1, 'cup', 'oz')).toBeNull();
  });

  it('refuses count units', () => {
    expect(convert(1, 'serving', 'slice')).toBeNull();
    expect(convert(1, 'g', 'serving')).toBeNull();
  });

  it('rejects non-numeric input', () => {
    expect(convert('abc', 'g', 'oz')).toBeNull();
    expect(convert(undefined, 'g', 'oz')).toBeNull();
  });

  it('round-trips without drift', () => {
    const there = convert(250, 'g', 'lb');
    expect(convert(there, 'lb', 'g')).toBeCloseTo(250, 9);
  });
});

describe('canConvert', () => {
  it('is true within a dimension and false across one', () => {
    expect(canConvert('g', 'lb')).toBe(true);
    expect(canConvert('g', 'cup')).toBe(false);
    expect(canConvert('g', 'nonsense')).toBe(false);
  });
});

describe('toBase', () => {
  it('uses grams for mass and millilitres for volume', () => {
    expect(toBase(2, 'lb')).toBeCloseTo(907.18474, 5);
    expect(toBase(2, 'l')).toBe(2000);
  });

  it('returns null for an unknown unit', () => {
    expect(toBase(1, 'furlong')).toBeNull();
  });
});

describe('systemOf', () => {
  it('separates metric from imperial', () => {
    expect(systemOf('g')).toBe('metric');
    expect(systemOf('ml')).toBe('metric');
    expect(systemOf('lb')).toBe('imperial');
    expect(systemOf('cup')).toBe('imperial');
  });

  it('returns null for a count unit', () => {
    expect(systemOf('slice')).toBeNull();
  });
});

describe('pickDisplayUnit', () => {
  it('keeps metric mass in grams', () => {
    expect(pickDisplayUnit(900, MASS, 'metric').unit).toBe('g');
    expect(pickDisplayUnit(5000, MASS, 'metric').quantity).toBe(5000);
  });

  it('picks the largest imperial unit that leaves at least 1', () => {
    expect(pickDisplayUnit(100, MASS, 'imperial').unit).toBe('oz');
    expect(pickDisplayUnit(5000, MASS, 'imperial').unit).toBe('lb');
  });

  it('defaults to metric', () => {
    expect(pickDisplayUnit(900, MASS).unit).toBe('g');
  });

  it('falls back to the smallest unit for a tiny amount', () => {
    expect(pickDisplayUnit(0.5, VOLUME, 'metric').unit).toBe('ml');
    expect(pickDisplayUnit(0.5, VOLUME, 'imperial').unit).toBe('tsp');
  });
});

describe('sumQuantities', () => {
  it('adds mixed mass units into one total', () => {
    const result = sumQuantities([{ quantity: 500, unit: 'g' }, { quantity: 1, unit: 'lb' }]);
    expect(result).toHaveLength(1);
    expect(result[0].dimension).toBe(MASS);
    // One metric entry and one imperial entry. Metric wins the tie.
    expect(result[0].unit).toBe('g');
    expect(result[0].quantity).toBeCloseTo(953.592, 2);
  });

  it('reports a metric total in metric units', () => {
    const result = sumQuantities([{ quantity: 500, unit: 'g' }, { quantity: 300, unit: 'g' }]);
    expect(result[0].unit).toBe('g');
    expect(result[0].quantity).toBe(800);
  });

  it('reports an imperial total in imperial units', () => {
    const result = sumQuantities([{ quantity: 8, unit: 'oz' }, { quantity: 1, unit: 'lb' }]);
    expect(result[0].unit).toBe('lb');
    expect(result[0].quantity).toBeCloseTo(1.5, 6);
  });

  it('follows the majority system when units are mixed', () => {
    const result = sumQuantities([
      { quantity: 500, unit: 'g' }, { quantity: 200, unit: 'g' }, { quantity: 1, unit: 'lb' },
    ]);
    expect(result[0].unit).toBe('g');
  });

  it('keeps mass and volume apart', () => {
    const result = sumQuantities([{ quantity: 100, unit: 'g' }, { quantity: 2, unit: 'cup' }]);
    expect(result).toHaveLength(2);
    expect(result.map((r) => r.dimension).sort()).toEqual([MASS, VOLUME]);
  });

  it('keeps different count units apart', () => {
    const result = sumQuantities([{ quantity: 2, unit: 'slice' }, { quantity: 3, unit: 'piece' }]);
    expect(result).toHaveLength(2);
  });

  it('adds the same count unit', () => {
    const result = sumQuantities([{ quantity: 2, unit: 'slice' }, { quantity: 3, unit: 'slice' }]);
    expect(result).toHaveLength(1);
    expect(result[0].quantity).toBe(5);
  });

  it('skips unknown units and bad quantities', () => {
    const result = sumQuantities([
      { quantity: 1, unit: 'furlong' },
      { quantity: 'abc', unit: 'g' },
      { quantity: 100, unit: 'g' },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].unit).toBe('g');
    expect(result[0].quantity).toBe(100);
  });

  it('returns an empty list for no input', () => {
    expect(sumQuantities([])).toEqual([]);
  });
});

describe('formatQuantity', () => {
  it('trims trailing zeros', () => {
    expect(formatQuantity(1.5, 'cup')).toBe('1.5 cup');
    expect(formatQuantity(2.0, 'g')).toBe('2 g');
    expect(formatQuantity(1.23456, 'g')).toBe('1.23 g');
  });

  it('returns an empty string for a bad number', () => {
    expect(formatQuantity('abc', 'g')).toBe('');
  });
});

describe('isValidDensity', () => {
  it('accepts a finite number greater than 0', () => {
    expect(isValidDensity(0.5)).toBe(true);
    expect(isValidDensity(1.03)).toBe(true);
  });

  it('rejects everything else', () => {
    for (const d of [0, -1, NaN, Infinity, -Infinity, '0.95', null, undefined, {}]) {
      expect(isValidDensity(d)).toBe(false);
    }
  });
});

describe('convert and canConvert with a density', () => {
  it('converts volume to mass and mass to volume', () => {
    expect(convert(1, 'cup', 'g', 0.5)).toBeCloseTo(118.29, 2);
    expect(convert(118.29412, 'g', 'cup', 0.5)).toBeCloseTo(1, 2);
    expect(convert(1, 'tbsp', 'oz', 1)).toBeCloseTo(0.52, 2);
    expect(canConvert('g', 'cup', 0.5)).toBe(true);
    expect(canConvert('cup', 'g', 0.5)).toBe(true);
  });

  it('covers every mass and volume unit', () => {
    expect(convert(1, 'lb', 'l', 1)).toBeCloseTo(0.45359237, 8);
    expect(convert(1, 'l', 'lb', 1)).toBeCloseTo(1000 / 453.59237, 8);
    expect(convert(1, 'tsp', 'g', 2)).toBeCloseTo(9.8578, 4);
    expect(convert(100, 'ml', 'oz', 1)).toBeCloseTo(100 / 28.349523125, 8);
    expect(convert(50, 'g', 'ml', 1.25)).toBe(40);
  });

  it('keeps same-dimension conversion unchanged when a density is given', () => {
    expect(convert(1, 'lb', 'g', 0.5)).toBeCloseTo(453.59237, 5);
    expect(convert(2, 'cup', 'cup', 0.5)).toBe(2);
  });

  it('refuses mass and volume without a valid density', () => {
    expect(convert(1, 'cup', 'g')).toBeNull();
    expect(canConvert('g', 'cup')).toBe(false);
    for (const d of [0, -1, NaN, Infinity, '0.95', null]) {
      expect(convert(1, 'cup', 'g', d)).toBeNull();
      expect(canConvert('g', 'cup', d)).toBe(false);
    }
  });

  it('never converts count units', () => {
    expect(convert(1, 'slice', 'g', 0.5)).toBeNull();
    expect(convert(1, 'cup', 'piece', 0.5)).toBeNull();
    expect(canConvert('serving', 'ml', 1)).toBe(false);
  });
});

describe('sumQuantities with a density', () => {
  it('keeps mass and volume apart without a density, with today\'s three keys', () => {
    const totals = sumQuantities([{ quantity: 100, unit: 'g' }, { quantity: 2, unit: 'cup' }]);
    expect(totals).toHaveLength(2);
    for (const total of totals) {
      expect(Object.keys(total).sort()).toEqual(['dimension', 'quantity', 'unit']);
    }
  });

  it('keeps mass and volume apart with an invalid density', () => {
    const totals = sumQuantities([{ quantity: 100, unit: 'g' }, { quantity: 2, unit: 'cup' }], { density: 0 });
    expect(totals).toHaveLength(2);
    expect(totals[0]).not.toHaveProperty('convertedWithDensity');
  });

  it('merges into mass on a tie, marked convertedWithDensity', () => {
    const totals = sumQuantities([{ quantity: 200, unit: 'g' }, { quantity: 1, unit: 'cup' }], { density: 0.5 });
    expect(totals).toHaveLength(1);
    expect(totals[0].dimension).toBe(MASS);
    expect(totals[0].unit).toBe('g');
    expect(totals[0].quantity).toBeCloseTo(318.29, 2);
    expect(totals[0].convertedWithDensity).toBe(true);
  });

  it('reports in volume when more entries used volume', () => {
    const totals = sumQuantities([
      { quantity: 100, unit: 'g' }, { quantity: 100, unit: 'ml' }, { quantity: 300, unit: 'ml' },
    ], { density: 1 });
    expect(totals).toEqual([{ dimension: VOLUME, quantity: 500, unit: 'ml', convertedWithDensity: true }]);
  });

  it('picks the imperial system when most entries were imperial', () => {
    const totals = sumQuantities([
      { quantity: 1, unit: 'cup' }, { quantity: 1, unit: 'cup' }, { quantity: 8, unit: 'oz' },
    ], { density: 1 });
    expect(totals).toHaveLength(1);
    expect(totals[0].dimension).toBe(VOLUME);
    expect(totals[0].unit).toBe('cup');
    expect(totals[0].quantity).toBeCloseTo(2 + 8 * 28.349523125 / 236.5882365, 6);
  });

  it('leaves count units apart and unmarked', () => {
    const totals = sumQuantities([
      { quantity: 2, unit: 'slice' }, { quantity: 100, unit: 'g' }, { quantity: 1, unit: 'cup' },
    ], { density: 1 });
    expect(totals).toHaveLength(2);
    expect(totals[0]).toEqual({ dimension: 'count:slice', quantity: 2, unit: 'slice' });
    expect(totals[1].convertedWithDensity).toBe(true);
  });

  it('does not mark a single-dimension total even with a density', () => {
    const totals = sumQuantities([{ quantity: 100, unit: 'g' }, { quantity: 50, unit: 'g' }], { density: 1 });
    expect(totals).toEqual([{ dimension: MASS, quantity: 150, unit: 'g' }]);
  });
});

describe('densityFromServing', () => {
  it('reads cups and grams', () => {
    expect(densityFromServing('1 cup (240g)')).toBeCloseTo(1.0144, 4);
  });

  it('reads tablespoons and grams', () => {
    // 32 / 29.5735295625 = 1.082049 (the card rounded it to 1.0821).
    expect(densityFromServing('2 tbsp (32 g)')).toBeCloseTo(32 / 29.5735295625, 6);
    expect(densityFromServing('2 tbsp (32 g)')).toBeCloseTo(1.0821, 3);
  });

  it('prefers the metric volume over cups', () => {
    expect(densityFromServing('1 cup (240 ml) = 228 g')).toBeCloseTo(0.95, 4);
  });

  it('treats fl oz as a volume, never a mass', () => {
    expect(densityFromServing('8 fl oz (240 ml)')).toBeNull();
    expect(densityFromServing('8 fl oz (228 g)')).toBeCloseTo(228 / (8 * 29.5735), 6);
    expect(servingAmounts('8 fl. oz').millilitres).toBeCloseTo(236.588, 3);
  });

  it('returns null when an amount is missing', () => {
    expect(densityFromServing('55 g')).toBeNull();
    expect(densityFromServing('1 cup')).toBeNull();
    expect(densityFromServing('1 large egg (50 g)')).toBeNull();
    expect(densityFromServing('')).toBeNull();
    expect(densityFromServing(null)).toBeNull();
    expect(densityFromServing(undefined)).toBeNull();
  });

  it('discards implausible results', () => {
    expect(densityFromServing('1 cup (2400 g)')).toBeNull();
    expect(densityFromServing('1 l (10 g)')).toBeNull();
  });

  it('reads fractions, mixed numbers, long unit words and kg/mg/lb', () => {
    expect(densityFromServing('1/2 cup (60g)')).toBeCloseTo(60 / 118.29411825, 6);
    expect(densityFromServing('1 1/2 cups (360 grams)')).toBeCloseTo(1.0144, 4);
    expect(densityFromServing('1 Tablespoon (15 g)')).toBeCloseTo(15 / 14.78676478125, 6);
    expect(densityFromServing('1 l (1.03 kg)')).toBeCloseTo(1.03, 6);
    expect(densityFromServing('2 lbs (1 l)')).toBeCloseTo(0.90718474, 6);
    expect(densityFromServing('100 ml (95000 mg)')).toBeCloseTo(0.95, 6);
  });
});

describe('densityFromServing with the cup written as "c"', () => {
  it('reads the cup', () => {
    expect(densityFromServing('1 c (240g)')).toBeCloseTo(1.0144, 4);
    expect(servingAmounts('1 c').millilitres).toBe(ML_PER_CUP);
  });
});

describe('parseServingSize', () => {
  it.each([
    // Weights, volumes and compound sizes
    ['55g', 55, 'g'],
    ['30 grams', 30, 'g'],
    ['0.5 kg', 500, 'g'],
    ['500 mg', 0.5, 'g'],
    ['0.25 lb', 0.25, 'lb'],
    ['1 oz', 1, 'oz'],
    ['1 litre', 1, 'l'],
    ['1 c', 1, 'cup'],
    ['1 cup (240 g)', 1, 'cup'],
    ['2 tbsp (32 g)', 2, 'tbsp'],
    ['2 Teaspoons', 2, 'tsp'],
    // Fractions and mixed numbers
    ['1/2 cup (60g)', 0.5, 'cup'],
    ['1 1/2 cups (360 g)', 1.5, 'cup'],
    ['1/3 cup', 0.3333, 'cup'],
    // Fluid ounces are a volume, never the weight oz
    ['8 fl oz (240 ml)', 240, 'ml'],
    ['8 fl oz', 236.588, 'ml'],
    ['8 fl. oz.', 236.588, 'ml'],
    ['8 fluid ounces', 236.588, 'ml'],
    ['8 fluid oz', 236.588, 'ml'],
    ['8 fl ounces', 236.588, 'ml'],
    ['8 fl-oz', 236.588, 'ml'],
    ['12 US fl oz', 354.882, 'ml'],
    ['1 piece (8 fl oz)', 236.588, 'ml'],
    // Counts and unknown words
    ['2 slices', 2, 'slice'],
    ['1 serving', 1, 'serving'],
    ['3 pieces', 3, 'piece'],
    ['4 items', 4, 'item'],
    ['2 thick slices', 2, 'slice'],
    ['1 heaping tbsp', 1, 'tbsp'],
    ['2 slices (56g)', 56, 'g'],
    ['1 large egg (50 g)', 50, 'g'],
    ['3 cookies', 3, 'serving'],
    // An unreadable amount is skipped
    ['1/0 cup (60 g)', 60, 'g'],
    ['one scoop (30 g)', 30, 'g'],
  ])('reads %j as %d %s', (text, quantity, unit) => {
    expect(parseServingSize(text)).toEqual({ quantity, unit });
  });

  it.each(['', null, undefined, 42, 'one scoop', 'one cup', '1/0 cup'])('returns nulls for %j', (text) => {
    expect(parseServingSize(text)).toEqual({ quantity: null, unit: null });
  });

  it('gives the same answer when called again', () => {
    expect(parseServingSize('1 heaping tbsp')).toEqual(parseServingSize('1 heaping tbsp'));
  });
});

describe('knownUnit', () => {
  it('keeps every supported unit', () => {
    for (const unit of listUnits()) expect(knownUnit(unit)).toBe(unit);
  });

  it('reads anything else an old record may hold as serving', () => {
    for (const unit of ['bucket', 'G', '', null, undefined, 5, ['g'], 'constructor']) {
      expect(knownUnit(unit)).toBe('serving');
    }
  });
});

describe('cupWeightFromDensity', () => {
  it('gives grams in 1 cup to 1 decimal', () => {
    expect(cupWeightFromDensity(0.4)).toBe('94.6');
    expect(cupWeightFromDensity('0.4')).toBe('94.6');
  });

  it('gives an empty string for no usable density', () => {
    for (const d of [null, undefined, '', 0, -1, 'abc', NaN]) {
      expect(cupWeightFromDensity(d)).toBe('');
      expect(hasDensity(d)).toBe(false);
    }
  });
});
