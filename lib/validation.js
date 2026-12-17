/**
 * Shared request validation helpers for the API routes.
 */

import { randomUUID } from 'node:crypto';

const ALLOWED_URL_PROTOCOLS = new Set(['http:', 'https:']);

export const USER_NAME_MAX_LENGTH = 100;

// String.prototype.trim() leaves some Unicode whitespace in place (U+0085
// NEXT LINE among them). \s covers what trim() removes (including U+FEFF);
// \p{White_Space} adds the rest. The blank check, the length limit and the
// stored value all use this one set, so they cannot disagree.
// Every such character is in the BMP, so testing one UTF-16 unit at a time is
// exact. Scanning from each end stays linear on long inputs, where a
// /[...]+$/ regex would backtrack quadratically.
const WHITESPACE_CHAR = /^[\s\p{White_Space}]$/u;

/**
 * Strip every Unicode whitespace character from both ends of a name.
 *
 * @param {string} name - Raw name string
 * @returns {string} The name without surrounding whitespace
 */
export function trimUserName(name) {
  let start = 0;
  let end = name.length;
  while (start < end && WHITESPACE_CHAR.test(name[start])) start += 1;
  while (end > start && WHITESPACE_CHAR.test(name[end - 1])) end -= 1;
  return name.slice(start, end);
}

/**
 * Count the characters (Unicode code points) in a string, stopping at `stop`.
 *
 * String length counts UTF-16 units, so a character above U+FFFF (an emoji,
 * or a CJK Extension B ideograph such as U+20BB7) would count as two.
 * Stopping early keeps a very long name cheap to reject.
 *
 * @param {string} value - String to measure
 * @param {number} stop - Count at which to stop counting
 * @returns {number} Code points in value, capped at stop
 */
function countCodePoints(value, stop) {
  let count = 0;
  for (const _char of value) {
    count += 1;
    if (count >= stop) break;
  }
  return count;
}

/**
 * Validate a user's display name. Surrounding whitespace does not count.
 *
 * @param {unknown} name - Raw name from the request body
 * @returns {string | null} Error message, or null when the name is valid
 */
export function validateUserName(name) {
  if (typeof name !== 'string') {
    return 'Name is required';
  }

  const trimmed = trimUserName(name);
  if (!trimmed) {
    return 'Name is required';
  }

  if (countCodePoints(trimmed, USER_NAME_MAX_LENGTH + 1) > USER_NAME_MAX_LENGTH) {
    return `Name must be ${USER_NAME_MAX_LENGTH} characters or fewer`;
  }

  return null;
}

/**
 * Every unit a meal ingredient or meal serving may use.
 *
 * Mirrors listUnits() in src/utils/units.js. A unit test keeps the two equal,
 * so the API does not import front-end code.
 */
export const MEAL_UNITS = ['g', 'oz', 'lb', 'ml', 'l', 'cup', 'tbsp', 'tsp', 'serving', 'slice', 'piece', 'item'];

const INGREDIENT_TEXT_FIELDS = ['name', 'productUrl', 'barcode', 'notes'];
const TRIMMED_TEXT_FIELDS = new Set(['name', 'productUrl', 'barcode']);
const INGREDIENT_NUMBER_FIELDS = [
  'servingSizeQuantity',
  'servingsPerContainer',
  'caloriesPerServing',
  'proteinPerServing',
  'carbsPerServing',
  'fatPerServing',
  'servingsUsed',
  'price',
];

/**
 * Check that a product URL is a well-formed http(s) URL.
 *
 * `new URL()` alone is not enough. It accepts `javascript:alert(1)` and
 * `data:text/html,...`, and the client renders this value into an anchor href.
 *
 * @param {string} value - Raw URL string
 * @returns {boolean} True if the URL is safe to store and render
 */
export function isSafeHttpUrl(value) {
  if (!value || typeof value !== 'string') {
    return false;
  }

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }

  if (!ALLOWED_URL_PROTOCOLS.has(parsed.protocol)) {
    return false;
  }

  // A protocol-only URL such as "https:" parses but has no host.
  return Boolean(parsed.hostname);
}

/**
 * Validate every ingredient product URL on a meal payload.
 *
 * @param {Array} ingredients - Ingredient list from the request body
 * @returns {string | null} Error message, or null when every URL is valid
 */
export function findInvalidIngredientUrl(ingredients) {
  if (!Array.isArray(ingredients)) {
    return null;
  }

  for (const ingredient of ingredients) {
    const url = ingredient?.productUrl;
    if (url && typeof url === 'string' && url.trim()) {
      if (!isSafeHttpUrl(url.trim())) {
        return `Invalid URL for ingredient: ${ingredient.name || 'unnamed'}`;
      }
    }
  }

  return null;
}

function isBlank(value) {
  return value === undefined || value === null || value === '';
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Number() turns true into 1 and [4] into 4, so only numbers and strings count.
function toFiniteNumber(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return NaN;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : NaN;
}

function isNonNegativeNumberField(value) {
  return isBlank(value) || toFiniteNumber(value) >= 0;
}

function isTextField(value) {
  return value === undefined || value === null || typeof value === 'string';
}

function ingredientLabel(ingredient) {
  return typeof ingredient.name === 'string' && ingredient.name.trim() ? ingredient.name.trim() : 'unnamed';
}

/**
 * Check the type of every text, number and unit field on one meal ingredient.
 *
 * @param {object} ingredient - A plain-object ingredient from the request body
 * @returns {string | null} Error message, or null when every field is valid
 */
function findInvalidIngredientField(ingredient) {
  for (const field of INGREDIENT_TEXT_FIELDS) {
    if (!isTextField(ingredient[field])) {
      return `${field} must be text for ingredient: ${ingredientLabel(ingredient)}`;
    }
  }

  for (const field of INGREDIENT_NUMBER_FIELDS) {
    if (!isNonNegativeNumberField(ingredient[field])) {
      return `${field} must be a number of 0 or more for ingredient: ${ingredientLabel(ingredient)}`;
    }
  }

  const unit = ingredient.servingSizeUnit;
  if (!isBlank(unit) && !MEAL_UNITS.includes(unit)) {
    return `Invalid unit for ingredient: ${ingredientLabel(ingredient)}`;
  }

  return null;
}

function isPositiveNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0;
}

/**
 * Validate every ingredient density on a meal payload.
 *
 * A missing, null or blank density is fine: meals saved before densities
 * existed have none.
 *
 * @param {Array} ingredients - Ingredient list from the request body
 * @returns {string | null} Error message, or null when every density is valid
 */
export function findInvalidIngredientDensity(ingredients) {
  if (!Array.isArray(ingredients)) {
    return null;
  }

  for (const ingredient of ingredients) {
    const density = ingredient?.density;
    if (isBlank(density)) continue;
    if (!isPositiveNumber(density)) {
      return `Invalid density for ingredient: ${ingredient.name || 'unnamed'}`;
    }
  }

  return null;
}

/**
 * Validate the shared fields of a meal create/update payload.
 *
 * @param {object} mealData - Request body
 * @returns {string | null} Error message, or null when the payload is valid
 */
export function validateMealPayload(mealData) {
  if (!mealData || typeof mealData !== 'object') {
    return 'Meal data is required';
  }

  if (!mealData.name || typeof mealData.name !== 'string' || !mealData.name.trim()) {
    return 'Meal name is required';
  }

  if (!(toFiniteNumber(mealData.servingsPerMeal) > 0)) {
    return 'Servings per meal must be greater than 0';
  }

  if (!isTextField(mealData.notes)) {
    return 'Meal notes must be text';
  }

  if (Array.isArray(mealData.ingredients)) {
    if (!mealData.ingredients.every(isPlainObject)) {
      return 'Each ingredient must be an object';
    }

    for (const ingredient of mealData.ingredients) {
      const fieldError = findInvalidIngredientField(ingredient);
      if (fieldError) return fieldError;
    }
  }

  return findInvalidIngredientUrl(mealData.ingredients)
    ?? findInvalidIngredientDensity(mealData.ingredients);
}

function ingredientId(value) {
  if (typeof value === 'string' && value) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return randomUUID();
}

/**
 * Build one stored meal ingredient from a validated ingredient.
 *
 * Only the fields the meal form writes are kept, each with its type. The
 * legacy `servingSize` label from label scans is kept when it is text.
 *
 * @param {object} ingredient - Validated ingredient from the request body
 * @returns {object} Ingredient fields to persist
 */
export function buildMealIngredient(ingredient) {
  const built = { id: ingredientId(ingredient.id) };

  if (typeof ingredient.sourceIngredientId === 'string' && ingredient.sourceIngredientId) {
    built.sourceIngredientId = ingredient.sourceIngredientId;
  }

  for (const field of INGREDIENT_TEXT_FIELDS) {
    const value = typeof ingredient[field] === 'string' ? ingredient[field] : '';
    built[field] = TRIMMED_TEXT_FIELDS.has(field) ? value.trim() : value;
  }

  for (const field of INGREDIENT_NUMBER_FIELDS) {
    built[field] = numberOrNull(ingredient[field]);
  }

  built.servingSizeUnit = MEAL_UNITS.includes(ingredient.servingSizeUnit) ? ingredient.servingSizeUnit : 'serving';
  built.density = numberOrNull(ingredient.density);

  if (typeof ingredient.servingSize === 'string') {
    built.servingSize = ingredient.servingSize;
  }

  return built;
}

/**
 * Build the stored meal document fields from a validated payload.
 *
 * The API writes only these fields. It never trusts client-supplied
 * `userId`, `_id` or `createdAt` values.
 *
 * @param {object} mealData - Validated request body
 * @returns {object} Fields to persist
 */
export function buildMealFields(mealData) {
  return {
    name: mealData.name.trim(),
    notes: typeof mealData.notes === 'string' ? mealData.notes : '',
    servingSize: typeof mealData.servingSize === 'number' && Number.isFinite(mealData.servingSize)
      ? mealData.servingSize
      : null,
    servingUnit: MEAL_UNITS.includes(mealData.servingUnit) ? mealData.servingUnit : 'g',
    servingSizeUsesDensity: mealData.servingSizeUsesDensity === true,
    servingsPerMeal: Number(mealData.servingsPerMeal),
    ingredients: Array.isArray(mealData.ingredients) ? mealData.ingredients.map(buildMealIngredient) : [],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Validate a pantry ingredient payload.
 *
 * @param {object} data - Request body
 * @returns {string | null} Error message, or null when the payload is valid
 */
export function validateIngredientPayload(data) {
  if (!data || typeof data !== 'object') {
    return 'Ingredient data is required';
  }

  if (!data.name || typeof data.name !== 'string' || !data.name.trim()) {
    return 'Ingredient name is required';
  }

  if (data.productUrl && typeof data.productUrl === 'string' && data.productUrl.trim()) {
    if (!isSafeHttpUrl(data.productUrl.trim())) {
      return 'Product URL must be a full http:// or https:// address';
    }
  }

  for (const field of ['caloriesPerServing', 'proteinPerServing', 'carbsPerServing', 'fatPerServing', 'price', 'servingSizeQuantity', 'servingsPerContainer']) {
    const value = data[field];
    if (value === null || value === undefined || value === '') continue;
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) {
      return `${field} must be a number of 0 or more`;
    }
  }

  if (!isBlank(data.density) && !isPositiveNumber(data.density)) {
    return 'density must be a number greater than 0';
  }

  if (!isBlank(data.servingSizeUnit) && !MEAL_UNITS.includes(data.servingSizeUnit)) {
    return `servingSizeUnit must be one of: ${MEAL_UNITS.join(', ')}`;
  }

  return null;
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

/**
 * Build the stored fields for a pantry ingredient.
 *
 * @param {object} data - Validated request body
 * @returns {object} Fields to persist
 */
export function buildIngredientFields(data) {
  return {
    name: data.name.trim(),
    brand: typeof data.brand === 'string' ? data.brand.trim() : '',
    barcode: typeof data.barcode === 'string' ? data.barcode.trim() : '',
    servingSizeQuantity: numberOrNull(data.servingSizeQuantity),
    servingSizeUnit: MEAL_UNITS.includes(data.servingSizeUnit) ? data.servingSizeUnit : 'serving',
    servingsPerContainer: numberOrNull(data.servingsPerContainer),
    caloriesPerServing: numberOrNull(data.caloriesPerServing),
    proteinPerServing: numberOrNull(data.proteinPerServing),
    carbsPerServing: numberOrNull(data.carbsPerServing),
    fatPerServing: numberOrNull(data.fatPerServing),
    price: numberOrNull(data.price),
    productUrl: typeof data.productUrl === 'string' ? data.productUrl.trim() : '',
    notes: typeof data.notes === 'string' ? data.notes : '',
    density: numberOrNull(data.density),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Validate a macro target payload.
 *
 * Every field is optional. A null clears that target.
 *
 * @param {object} data - Request body
 * @returns {string | null} Error message, or null when valid
 */
export function validateTargets(data) {
  if (!data || typeof data !== 'object') {
    return 'Targets are required';
  }

  for (const field of ['calories', 'protein', 'carbs', 'fat']) {
    const value = data[field];
    if (value === null || value === undefined || value === '') continue;
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) {
      return `${field} target must be a number of 0 or more`;
    }
  }

  return null;
}

/**
 * Build the stored macro target fields.
 *
 * @param {object} data - Validated request body
 * @returns {object} Target fields
 */
export function buildTargets(data) {
  return {
    calories: numberOrNull(data.calories),
    protein: numberOrNull(data.protein),
    carbs: numberOrNull(data.carbs),
    fat: numberOrNull(data.fat),
  };
}
