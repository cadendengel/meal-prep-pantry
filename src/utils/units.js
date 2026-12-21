/**
 * Unit handling for ingredient quantities.
 *
 * Units fall into dimensions. Quantities convert freely inside a dimension.
 * Mass and volume convert into each other only when the caller passes a
 * density in grams per millilitre. Count units ("slice", "piece") are each
 * their own dimension and never convert, because a slice of bread and a
 * piece of chicken do not relate.
 */

export const MASS = 'mass';
export const VOLUME = 'volume';
export const COUNT = 'count';

// Millilitres in one US cup. Declared before UNITS, which reads it at load.
export const ML_PER_CUP = 236.5882365;

// Factors convert one unit into the dimension's base unit.
// Mass base is the gram. Volume base is the millilitre.
const UNITS = {
  g: { dimension: MASS, factor: 1, label: 'g' },
  oz: { dimension: MASS, factor: 28.349523125, label: 'oz' },
  lb: { dimension: MASS, factor: 453.59237, label: 'lb' },

  ml: { dimension: VOLUME, factor: 1, label: 'ml' },
  l: { dimension: VOLUME, factor: 1000, label: 'l' },
  cup: { dimension: VOLUME, factor: ML_PER_CUP, label: 'cup' },
  tbsp: { dimension: VOLUME, factor: 14.78676478125, label: 'tbsp' },
  tsp: { dimension: VOLUME, factor: 4.92892159375, label: 'tsp' },

  // Count units do not convert. Each is its own dimension so that summing
  // never mixes them.
  serving: { dimension: 'count:serving', factor: 1, label: 'serving' },
  slice: { dimension: 'count:slice', factor: 1, label: 'slice' },
  piece: { dimension: 'count:piece', factor: 1, label: 'piece' },
  item: { dimension: 'count:item', factor: 1, label: 'item' },
};

// Which measuring system each unit belongs to. A total is reported in the
// system the user actually typed, so a recipe written in grams does not
// come back in ounces.
const SYSTEM = {
  g: 'metric', ml: 'metric', l: 'metric',
  oz: 'imperial', lb: 'imperial', cup: 'imperial', tbsp: 'imperial', tsp: 'imperial',
};

// Preferred display units per dimension and system, largest first. A total
// picks the largest unit that leaves a value of at least 1.
const DISPLAY_LADDER = {
  [MASS]: {
    metric: ['g'],
    imperial: ['lb', 'oz'],
  },
  [VOLUME]: {
    metric: ['l', 'ml'],
    imperial: ['cup', 'tbsp', 'tsp'],
  },
};

/**
 * List every supported unit key.
 *
 * @returns {string[]} Unit keys
 */
export function listUnits() {
  return Object.keys(UNITS);
}

/**
 * Read a stored unit, which older records may hold as anything.
 *
 * @param {*} unit - Stored unit
 * @returns {string} The unit when supported, otherwise "serving"
 */
export function knownUnit(unit) {
  return listUnits().includes(unit) ? unit : 'serving';
}

/**
 * Look up the dimension of a unit.
 *
 * @param {string} unit - Unit key
 * @returns {string | null} Dimension name, or null when the unit is unknown
 */
export function dimensionOf(unit) {
  return UNITS[unit]?.dimension ?? null;
}

/**
 * Report whether a unit belongs to a count dimension.
 *
 * @param {string} unit - Unit key
 * @returns {boolean} True for serving, slice, piece and item
 */
export function isCountUnit(unit) {
  const dimension = dimensionOf(unit);
  return typeof dimension === 'string' && dimension.startsWith('count:');
}

/**
 * Report whether a value is a usable density.
 *
 * @param {*} d - Candidate density in grams per millilitre
 * @returns {boolean} True only for a finite number greater than 0
 */
export function isValidDensity(d) {
  return typeof d === 'number' && Number.isFinite(d) && d > 0;
}

/**
 * Report whether a stored density is usable, accepting numeric strings
 * that older records may hold.
 *
 * @param {*} density - Stored density in grams per millilitre
 * @returns {boolean} True for a finite value greater than 0
 */
export function hasDensity(density) {
  return density !== null && density !== undefined && density !== ''
    && Number.isFinite(Number(density)) && Number(density) > 0;
}

/**
 * Grams in 1 cup for a stored density, to 1 decimal.
 *
 * @param {*} density - Stored density in grams per millilitre
 * @returns {string} The grams, or '' when there is no usable density
 */
export function cupWeightFromDensity(density) {
  return hasDensity(density) ? String(Math.round(Number(density) * ML_PER_CUP * 10) / 10) : '';
}

function isMassVolumePair(a, b) {
  return (a === MASS && b === VOLUME) || (a === VOLUME && b === MASS);
}

/**
 * Report whether two units can convert into each other.
 *
 * @param {string} from - Source unit
 * @param {string} to - Target unit
 * @param {number} [density] - Grams per millilitre, which lets mass and volume convert
 * @returns {boolean} True when both share a dimension, or are mass and volume with a valid density
 */
export function canConvert(from, to, density) {
  const a = dimensionOf(from);
  const b = dimensionOf(to);
  if (a !== null && a === b) return true;
  return isValidDensity(density) && isMassVolumePair(a, b);
}

/**
 * Convert a quantity between two units.
 *
 * @param {number} quantity - Amount in the source unit
 * @param {string} from - Source unit
 * @param {string} to - Target unit
 * @param {number} [density] - Grams per millilitre, which lets mass and volume convert
 * @returns {number | null} Converted amount, or null when conversion is impossible
 */
export function convert(quantity, from, to, density) {
  const amount = Number(quantity);
  if (!Number.isFinite(amount)) return null;
  if (!canConvert(from, to, density)) return null;
  if (from === to) return amount;

  const base = amount * UNITS[from].factor;
  const fromDimension = UNITS[from].dimension;
  if (fromDimension === UNITS[to].dimension) {
    return base / UNITS[to].factor;
  }

  // Across mass and volume: grams / density = millilitres, and back.
  const converted = fromDimension === MASS ? base / density : base * density;
  return converted / UNITS[to].factor;
}

/**
 * Convert a quantity into its dimension's base unit.
 *
 * @param {number} quantity - Amount
 * @param {string} unit - Unit key
 * @returns {number | null} Amount in the base unit
 */
export function toBase(quantity, unit) {
  const amount = Number(quantity);
  if (!Number.isFinite(amount) || !UNITS[unit]) return null;
  return amount * UNITS[unit].factor;
}

/**
 * Report which measuring system a unit belongs to.
 *
 * @param {string} unit - Unit key
 * @returns {string | null} "metric", "imperial", or null for count units
 */
export function systemOf(unit) {
  return SYSTEM[unit] ?? null;
}

/**
 * Choose a readable unit for a total expressed in a dimension's base unit.
 *
 * @param {number} baseAmount - Amount in the base unit
 * @param {string} dimension - Dimension name
 * @param {string} [system='metric'] - Measuring system to report in
 * @returns {{quantity: number, unit: string}} Display quantity and unit
 */
export function pickDisplayUnit(baseAmount, dimension, system = 'metric') {
  const ladders = DISPLAY_LADDER[dimension];
  if (!ladders) {
    // Count dimensions have exactly one unit.
    const unit = Object.keys(UNITS).find((u) => UNITS[u].dimension === dimension);
    return { quantity: baseAmount, unit: unit || 'serving' };
  }

  const ladder = ladders[system] || ladders.metric;

  for (const unit of ladder) {
    const value = baseAmount / UNITS[unit].factor;
    if (value >= 1) {
      return { quantity: value, unit };
    }
  }

  const smallest = ladder[ladder.length - 1];
  return { quantity: baseAmount / UNITS[smallest].factor, unit: smallest };
}

/**
 * Sum quantities that may use different units, grouping by dimension.
 *
 * Mixed mass units collapse into one total. Mass and volume stay apart,
 * unless options.density gives a valid density: then they merge into one
 * total, in the dimension more entries used (a tie goes to mass), marked
 * with convertedWithDensity: true.
 *
 * @param {Array<{quantity: number, unit: string}>} entries - Quantities to add
 * @param {{density?: number}} [options] - Optional density in grams per millilitre
 * @returns {Array<{dimension: string, quantity: number, unit: string, convertedWithDensity?: true}>} One total per dimension
 */
export function sumQuantities(entries, options) {
  const byDimension = new Map();

  for (const entry of entries) {
    const dimension = dimensionOf(entry?.unit);
    if (dimension === null) continue;

    const base = toBase(entry.quantity, entry.unit);
    if (base === null) continue;

    if (!byDimension.has(dimension)) {
      byDimension.set(dimension, { total: 0, metric: 0, imperial: 0, count: 0 });
    }

    const bucket = byDimension.get(dimension);
    bucket.total += base;
    bucket.count += 1;

    // Remember which system the inputs used, so the total is reported the
    // same way round.
    const system = systemOf(entry.unit);
    if (system) bucket[system] += 1;
  }

  const density = options?.density;
  if (isValidDensity(density) && byDimension.has(MASS) && byDimension.has(VOLUME)) {
    const mass = byDimension.get(MASS);
    const volume = byDimension.get(VOLUME);
    const target = volume.count > mass.count ? VOLUME : MASS;
    const total = target === MASS
      ? mass.total + volume.total * density
      : volume.total + mass.total / density;
    const metric = mass.metric + volume.metric;
    const imperial = mass.imperial + volume.imperial;
    const system = imperial > metric ? 'imperial' : 'metric';
    const display = pickDisplayUnit(total, target, system);
    const merged = { dimension: target, quantity: display.quantity, unit: display.unit, convertedWithDensity: true };

    const results = [];
    let mergedPlaced = false;
    for (const [dimension, bucket] of byDimension.entries()) {
      if (dimension === MASS || dimension === VOLUME) {
        if (!mergedPlaced) results.push(merged);
        mergedPlaced = true;
        continue;
      }
      const countDisplay = pickDisplayUnit(bucket.total, dimension, bucket.imperial > bucket.metric ? 'imperial' : 'metric');
      results.push({ dimension, quantity: countDisplay.quantity, unit: countDisplay.unit });
    }
    return results;
  }

  return Array.from(byDimension.entries()).map(([dimension, bucket]) => {
    const system = bucket.imperial > bucket.metric ? 'imperial' : 'metric';
    const display = pickDisplayUnit(bucket.total, dimension, system);
    return { dimension, quantity: display.quantity, unit: display.unit };
  });
}

// One amount: a mixed number ("1 1/2"), a fraction, a decimal or an integer.
// The longer forms come first, because regex alternation is ordered.
const AMOUNT = String.raw`(\d+\s+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|\d*\.\d+|\d+)`;

// The unit words, each list written once and shared by every pattern below.
const FL_OZ_WORDS = String.raw`(?:fl\.?|fluid)[\s-]*(?:oz|ounces?)`;
const MASS_WORDS = 'kilograms?|kg|milligrams?|mg|grams?|g|ounces?|oz|pounds?|lbs?';
const VOLUME_WORDS = 'millilit(?:er|re)s?|ml|lit(?:er|re)s?|l|cups?|c|tablespoons?|tbsp|teaspoons?|tsp';
const COUNT_WORDS = 'servings?|slices?|pieces?|items?';

const FL_OZ_PATTERN = new RegExp(`${AMOUNT}\\s*${FL_OZ_WORDS}\\b\\.?`, 'g');
const MASS_PATTERN = new RegExp(`${AMOUNT}\\s*(${MASS_WORDS})\\b`, 'g');
const VOLUME_PATTERN = new RegExp(`${AMOUNT}\\s*(${VOLUME_WORDS})\\b`, 'g');

// Any unit word, named by its kind. Fluid ounces come first, so that their
// "oz" is never read as the weight.
const UNIT_WORD = `(?:(?<flOz>${FL_OZ_WORDS})|(?<mass>${MASS_WORDS})|(?<volume>${VOLUME_WORDS})|(?<count>${COUNT_WORDS}))\\b`;
const AMOUNT_PATTERN = new RegExp(AMOUNT, 'g');
const AMOUNT_WITH_UNIT_PATTERN = new RegExp(`${AMOUNT}\\s*${UNIT_WORD}`, 'g');
const FIRST_UNIT_WORD_PATTERN = new RegExp(`\\b${UNIT_WORD}`);

const GRAMS_PER = { kg: 1000, mg: 0.001, g: 1, oz: UNITS.oz.factor, lb: UNITS.lb.factor };
const ML_PER = { ml: 1, l: 1000, cup: UNITS.cup.factor, tbsp: UNITS.tbsp.factor, tsp: UNITS.tsp.factor };
const FL_OZ_ML = 29.5735;

function parseAmount(raw) {
  const parts = raw.trim().split(/\s+(?=\d+\s*\/)/);
  let total = 0;
  for (const part of parts) {
    const text = part.replace(/\s+/g, '');
    if (text.includes('/')) {
      const [numerator, denominator] = text.split('/').map(Number);
      if (!denominator) return null;
      total += numerator / denominator;
    } else {
      total += parseFloat(text);
    }
  }
  return Number.isFinite(total) ? total : null;
}

function massUnitKey(word) {
  if (word === 'kg' || word.startsWith('kilogram')) return 'kg';
  if (word === 'mg' || word.startsWith('milligram')) return 'mg';
  if (word === 'g' || word.startsWith('gram')) return 'g';
  if (word === 'oz' || word.startsWith('ounce')) return 'oz';
  return 'lb';
}

function volumeUnitKey(word) {
  if (word === 'ml' || word.startsWith('millilit')) return 'ml';
  if (word === 'l' || word.startsWith('lit')) return 'l';
  if (word === 'c' || word.startsWith('cup')) return 'cup';
  if (word === 'tbsp' || word.startsWith('tablespoon')) return 'tbsp';
  return 'tsp';
}

/**
 * Read the mass and the volume amounts out of a serving-size string such
 * as "1 cup (240g)".
 *
 * "fl oz" is a volume, never the mass "oz". When the string gives both a
 * metric volume (ml or l) and another volume, the metric one is used.
 *
 * @param {string} text - Serving size text
 * @returns {{grams: number | null, millilitres: number | null}} The first mass in grams and the chosen volume in millilitres
 */
export function servingAmounts(text) {
  if (typeof text !== 'string') return { grams: null, millilitres: null };
  let cleaned = text.toLowerCase();

  // Fluid ounces first, and blank them out so the mass "oz" cannot see them.
  const otherVolumes = [];
  for (const match of cleaned.matchAll(FL_OZ_PATTERN)) {
    const amount = parseAmount(match[1]);
    if (amount !== null) otherVolumes.push(amount * FL_OZ_ML);
  }
  cleaned = cleaned.replace(FL_OZ_PATTERN, ' ');

  let grams = null;
  for (const match of cleaned.matchAll(MASS_PATTERN)) {
    const amount = parseAmount(match[1]);
    if (amount === null) continue;
    grams = amount * GRAMS_PER[massUnitKey(match[2])];
    break;
  }

  let metricVolume = null;
  for (const match of cleaned.matchAll(VOLUME_PATTERN)) {
    const amount = parseAmount(match[1]);
    if (amount === null) continue;
    const unit = volumeUnitKey(match[2]);
    const millilitres = amount * ML_PER[unit];
    if (unit === 'ml' || unit === 'l') {
      if (metricVolume === null) metricVolume = millilitres;
    } else {
      otherVolumes.push(millilitres);
    }
  }

  return {
    grams,
    millilitres: metricVolume ?? (otherVolumes.length ? otherVolumes[0] : null),
  };
}

/**
 * Express an amount in one of the app's own units.
 *
 * @param {number} amount - Amount in the unit that was read
 * @param {{flOz?: string, mass?: string, volume?: string, count?: string}} [word] - Named groups of a UNIT_WORD match; none means servings
 * @returns {{quantity: number, unit: string}} Quantity to at most 4 decimals, and a unit key
 */
function toAppUnit(amount, word = {}) {
  let quantity = amount;
  let unit = 'serving';
  if (word.flOz) {
    quantity *= FL_OZ_ML;
    unit = 'ml';
  } else if (word.mass) {
    unit = massUnitKey(word.mass);
    if (unit === 'kg' || unit === 'mg') {
      quantity *= GRAMS_PER[unit];
      unit = 'g';
    }
  } else if (word.volume) {
    unit = volumeUnitKey(word.volume);
  } else if (word.count) {
    unit = word.count.replace(/s$/, '');
  }
  return { quantity: Math.round(quantity * 1e4) / 1e4, unit };
}

/**
 * Read the serving size out of text such as "2 tbsp (32 g)".
 *
 * The first weight or volume wins, then fluid ounces (as ml), then a count
 * such as "2 slices". Failing those, the first number goes with the first
 * unit word anywhere ("1 heaping tbsp"), or with "serving" ("3 cookies").
 * An unreadable amount such as "1/0" is skipped.
 *
 * @param {string} text - Serving size text
 * @returns {{quantity: number | null, unit: string | null}} Amount and unit key, both null when no number can be read
 */
export function parseServingSize(text) {
  if (typeof text !== 'string') return { quantity: null, unit: null };
  const cleaned = text.toLowerCase();

  const readable = [];
  for (const match of cleaned.matchAll(AMOUNT_WITH_UNIT_PATTERN)) {
    const amount = parseAmount(match[1]);
    if (amount !== null) readable.push({ amount, word: match.groups });
  }
  const best = readable.find(({ word }) => word.mass || word.volume)
    ?? readable.find(({ word }) => word.flOz)
    ?? readable[0];
  if (best) return toAppUnit(best.amount, best.word);

  for (const match of cleaned.matchAll(AMOUNT_PATTERN)) {
    const amount = parseAmount(match[1]);
    if (amount !== null) return toAppUnit(amount, cleaned.match(FIRST_UNIT_WORD_PATTERN)?.groups);
  }
  return { quantity: null, unit: null };
}

/**
 * Report whether a density is plausible for a food, so that an OCR misread
 * or a data error does not become a stored density.
 *
 * @param {number} d - Grams per millilitre
 * @returns {boolean} True from 0.05 to 5 g/ml
 */
export function isPlausibleDensity(d) {
  return isValidDensity(d) && d >= 0.05 && d <= 5;
}

/**
 * Work out a density from a serving-size string that gives both a weight
 * and a volume, such as "1 cup (240g)".
 *
 * @param {string} text - Serving size text
 * @returns {number | null} Grams per millilitre (unrounded), or null when either amount is missing or the result is implausible
 */
export function densityFromServing(text) {
  const { grams, millilitres } = servingAmounts(text);
  if (!(grams > 0) || !(millilitres > 0)) return null;
  const density = grams / millilitres;
  return isPlausibleDensity(density) ? density : null;
}

/**
 * Format a quantity for display, trimming trailing zeros.
 *
 * @param {number} quantity - Amount
 * @param {string} unit - Unit key
 * @param {number} [decimals=2] - Maximum decimal places
 * @returns {string} Formatted text such as "1.5 cup"
 */
export function formatQuantity(quantity, unit, decimals = 2) {
  const amount = Number(quantity);
  if (!Number.isFinite(amount)) return '';
  const rounded = Number(amount.toFixed(decimals));
  return `${rounded} ${unit}`;
}
