/**
 * Meal calculation helpers.
 *
 * These were duplicated in MealEdit.jsx and MealForm.jsx. One copy keeps the
 * saved serving size and the displayed serving size in agreement.
 */

import { dimensionOf, isValidDensity, convert, toBase, MASS, VOLUME } from './units.js';

/**
 * Generate a client-side ingredient row id.
 *
 * @returns {string} Unique-enough id for React keys and row updates
 */
export function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

/**
 * Multiply a per-serving macro by the servings used.
 *
 * Missing or null fields count as zero. Without the guard the product is
 * NaN and the UI prints "NaN".
 *
 * @param {number | null | undefined} perServing - Macro per serving
 * @param {number | null | undefined} servingsUsed - Servings used
 * @returns {number} Total for this ingredient
 */
export function macroTotal(perServing, servingsUsed) {
  const amount = Number(perServing) || 0;
  const servings = Number(servingsUsed) || 0;
  return amount * servings;
}

/**
 * Cost of the part of an ingredient that a meal uses.
 *
 * With a servings-per-container count the price is prorated, so no servings
 * used costs nothing. Without one the share is unknown and the full price
 * counts.
 *
 * @param {object} ingredient - Ingredient record
 * @returns {number} Cost in dollars
 */
export function ingredientCost(ingredient) {
  const price = Number(ingredient?.price) || 0;
  if (price <= 0) return 0;

  const perContainer = Number(ingredient?.servingsPerContainer) || 0;
  const used = Number(ingredient?.servingsUsed) || 0;
  return perContainer > 0 ? price * (used / perContainer) : price;
}

/**
 * Total the four macros for one ingredient.
 *
 * @param {object} ingredient - Ingredient record
 * @returns {{calories: number, protein: number, carbs: number, fat: number}}
 */
export function calculateIngredientTotals(ingredient) {
  return {
    calories: macroTotal(ingredient?.caloriesPerServing, ingredient?.servingsUsed),
    protein: macroTotal(ingredient?.proteinPerServing, ingredient?.servingsUsed),
    carbs: macroTotal(ingredient?.carbsPerServing, ingredient?.servingsUsed),
    fat: macroTotal(ingredient?.fatPerServing, ingredient?.servingsUsed),
  };
}

/**
 * Cost of the parts of all ingredients that a meal uses.
 *
 * @param {Array} ingredients - Ingredient list
 * @returns {number} Cost in dollars; 0 when ingredients is not an array
 */
export function mealCost(ingredients) {
  if (!Array.isArray(ingredients)) return 0;
  return ingredients.reduce((sum, ingredient) => sum + ingredientCost(ingredient), 0);
}

/**
 * Total the four macros over a meal's ingredients.
 *
 * @param {Array} ingredients - Ingredient list
 * @returns {{calories: number, protein: number, carbs: number, fat: number}}
 *   All zeros when ingredients is not an array
 */
export function mealTotals(ingredients) {
  const totals = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  if (!Array.isArray(ingredients)) return totals;
  for (const ingredient of ingredients) {
    const t = calculateIngredientTotals(ingredient);
    totals.calories += t.calories;
    totals.protein += t.protein;
    totals.carbs += t.carbs;
    totals.fat += t.fat;
  }
  return totals;
}

/**
 * Divide a number, or each value of an object of numbers, by the servings.
 *
 * A missing, zero, negative or non-numeric servingsPerMeal divides by 1, so
 * old records never show NaN or Infinity.
 *
 * @param {number | object} value - A total, or an object of totals
 * @param {*} servingsPerMeal - Stored servingsPerMeal
 * @returns {number | object} The per-serving value; an object is a new object
 */
export function perServing(value, servingsPerMeal) {
  const n = Number(servingsPerMeal);
  const divisor = Number.isFinite(n) && n > 0 ? n : 1;
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, v / divisor]));
  }
  return value / divisor;
}

/**
 * Calculate meal serving size based on ingredients.
 *
 * When the meal has any mass amount, a volume amount whose ingredient has a
 * valid density is converted into grams and joins the meal's mass, and the
 * result gains usesDensity: true. Without a conversion the result has no
 * usesDensity key at all.
 *
 * Amounts are then grouped by dimension, not by raw unit. A mass or volume
 * group whose amounts all use one unit keeps that unit and its exact sum
 * (2 oz stays {oz: 2}). A group mixing units that convert into each other is
 * summed in the base unit: grams under 'g' for mass, millilitres under 'ml'
 * for volume (100 g + 1 oz gives {g: 128.35}). Count units (serving, slice,
 * piece, item) are each their own group, and a unit this app does not know
 * (an old record's 'cups') keeps its own raw-unit group. Keys follow the
 * order of each group's first ingredient, and hasMultipleUnits is true only
 * when two or more groups remain.
 *
 * @param {Array} ingredients - Ingredient list
 * @param {number} servingsPerMeal - Servings the meal yields
 * @returns {{totals: object, perServing: object, hasMultipleUnits: boolean, usesDensity?: true} | null}
 */
export function calculateMealServingSize(ingredients, servingsPerMeal) {
  if (!servingsPerMeal || servingsPerMeal <= 0) return null;
  if (!Array.isArray(ingredients)) return null;

  const hasQuantity = (ingredient) =>
    ingredient.servingSizeQuantity !== null && ingredient.servingSizeQuantity !== undefined;

  // Volume converts into grams only when the meal already weighs something.
  const hasMass = ingredients.some(
    (ingredient) => hasQuantity(ingredient) && dimensionOf(ingredient.servingSizeUnit || 'serving') === MASS
  );

  // Group amounts by dimension (unknown units by their raw unit). A Map keeps
  // the order of each group's first ingredient.
  const groups = new Map();
  let usedDensity = false;

  for (const ingredient of ingredients) {
    if (hasQuantity(ingredient)) {
      let unit = ingredient.servingSizeUnit || 'serving';
      // Calculate total amount of this ingredient used in the meal
      const servingsUsed = Number(ingredient.servingsUsed) || 0;
      let totalQuantity = (Number(ingredient.servingSizeQuantity) || 0) * servingsUsed;

      if (hasMass && dimensionOf(unit) === VOLUME && isValidDensity(ingredient.density)) {
        const grams = convert(totalQuantity, unit, 'g', ingredient.density);
        if (grams !== null) {
          unit = 'g';
          totalQuantity = grams;
          usedDensity = true;
        }
      }

      const dimension = dimensionOf(unit);
      const groupKey = dimension ?? `raw:${unit}`;
      let group = groups.get(groupKey);
      if (!group) {
        group = { dimension, units: new Set(), sum: 0, base: 0 };
        groups.set(groupKey, group);
      }
      group.units.add(unit);
      group.sum += totalQuantity;
      if (dimension === MASS || dimension === VOLUME) {
        group.base += toBase(totalQuantity, unit) ?? 0;
      }
    }
  }

  // If no ingredients with quantities, return null
  if (groups.size === 0) return null;

  // A single-unit group keeps its unit and exact sum; a group mixing
  // convertible units reports its base amount in g or ml.
  const byUnit = {};
  for (const group of groups.values()) {
    if (group.units.size === 1) {
      byUnit[[...group.units][0]] = group.sum;
    } else {
      byUnit[group.dimension === MASS ? 'g' : 'ml'] = group.base;
    }
  }

  // Divide by servings per meal for per-serving amount
  const perServing = {};
  for (const unit in byUnit) {
    perServing[unit] = byUnit[unit] / servingsPerMeal;
  }

  const result = {
    totals: byUnit,
    perServing,
    hasMultipleUnits: Object.keys(byUnit).length > 1,
  };
  if (usedDensity) result.usesDensity = true;
  return result;
}

/**
 * Text that is safe to render as a React child.
 *
 * Records saved by older versions can hold an object or array where a note
 * is expected; React throws on those, so only a non-blank string passes.
 *
 * @param {*} value - Stored field
 * @returns {string|null} The string, or null when there is nothing to show
 */
export function displayText(value) {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/**
 * A servings count that is safe to render.
 *
 * Only a non-blank string or a finite number passes, so 0 is still shown.
 * Compare the result with null, not by truthiness. Math should keep using
 * Number(value) || 1.
 *
 * @param {*} value - Stored servingsPerMeal
 * @returns {string|number|null} The value, or null when there is nothing to show
 */
export function displayServings(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  return displayText(value);
}

/**
 * Convert a serving count of one item into servings of a backup item.
 *
 * The servings of backup that give the same amount as servingsUsed servings
 * of primary. When the sizes are missing or the units cannot convert (a
 * piece into grams, or cups into grams with no density), the count is kept.
 *
 * @param {object} primary - Item with servingSizeQuantity, servingSizeUnit and density
 * @param {object} backup - Backup item with the same fields
 * @param {number | string} servingsUsed - Servings of primary
 * @returns {number} Servings of backup
 */
export function equivalentServings(primary, backup, servingsUsed) {
  const fallback = Number(servingsUsed) || 0;
  const primaryQty = Number(primary?.servingSizeQuantity);
  const backupQty = Number(backup?.servingSizeQuantity);
  if (!(primaryQty > 0) || !(backupQty > 0)) return fallback;

  const density = isValidDensity(backup.density) ? backup.density : primary.density;
  const converted = convert(
    Number(servingsUsed) * primaryQty,
    primary.servingSizeUnit,
    backup.servingSizeUnit,
    density,
  );
  if (converted === null || !Number.isFinite(converted)) return fallback;
  return converted / backupQty;
}

/**
 * Whether a backup item's macros differ a lot from the primary's for the
 * same amount used.
 *
 * The primary is taken at servingsUsed and the backup at the equivalent
 * servings (equivalentServings). A macro differs a lot when the gap is at
 * least 20% of the primary's value and at least 5 (kcal or g). Missing
 * values count as 0.
 *
 * @param {object} primary - The row's primary item values
 * @param {object} backup - A backup item's values
 * @param {number | string} servingsUsed - Servings of primary the meal uses
 * @returns {boolean} True when any of calories, protein, carbs or fat differs a lot
 */
export function backupDiffers(primary, backup, servingsUsed) {
  const a = calculateIngredientTotals({ ...primary, servingsUsed });
  const b = calculateIngredientTotals({
    ...backup,
    servingsUsed: equivalentServings(primary, backup, servingsUsed),
  });
  return ['calories', 'protein', 'carbs', 'fat'].some((key) => {
    const diff = Math.abs(b[key] - a[key]);
    // diff * 5 >= |a| is "at least 20%", written without 0.2 to avoid float error.
    return diff >= 5 && diff * 5 >= Math.abs(a[key]);
  });
}
