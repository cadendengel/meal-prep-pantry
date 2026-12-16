/**
 * Meal calculation helpers.
 *
 * These were duplicated in MealEdit.jsx and MealForm.jsx. One copy keeps the
 * saved serving size and the displayed serving size in agreement.
 */

import { dimensionOf, isValidDensity, convert, MASS, VOLUME } from './units.js';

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
 * valid density is converted into grams and added to the 'g' bucket, and the
 * result gains usesDensity: true. Without a conversion the result has no
 * usesDensity key at all.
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

  // Group ingredients by unit and sum total quantities used
  const byUnit = {};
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

      if (!byUnit[unit]) {
        byUnit[unit] = 0;
      }
      byUnit[unit] += totalQuantity;
    }
  }

  // If no ingredients with quantities, return null
  if (Object.keys(byUnit).length === 0) return null;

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
 * Check that a product URL is safe to place in an anchor href.
 *
 * Mirrors the API-side check in lib/validation.js. A "javascript:" URL
 * parses cleanly, so the protocol must be tested explicitly.
 *
 * @param {string} value - Raw URL string
 * @returns {boolean} True when the URL is http(s) with a host
 */
export function isSafeHttpUrl(value) {
  if (!value || typeof value !== 'string') {
    return false;
  }

  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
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
