/**
 * Shared request validation helpers for the API routes.
 */

import { randomUUID } from 'node:crypto';
import { isSafeHttpUrl } from './urlSafety.js';
import { hasValidCheckDigit } from './gtin.js';
import { isPlausibleBarcode } from '../src/utils/foodFacts.js';
import {
  MEAL_NAME_MAX_LENGTH,
  MEAL_NOTES_MAX_LENGTH,
  INGREDIENT_NAME_MAX_LENGTH,
  INGREDIENT_BRAND_MAX_LENGTH,
  INGREDIENT_BARCODE_MAX_LENGTH,
  INGREDIENT_PACKAGE_SIZE_MAX_LENGTH,
  PRODUCT_URL_MAX_LENGTH,
  STORE_MAX_LENGTH,
  INGREDIENT_NOTES_MAX_LENGTH,
  INGREDIENT_SERVING_SIZE_TEXT_MAX_LENGTH,
  INGREDIENT_ID_MAX_LENGTH,
  MEAL_MAX_INGREDIENTS,
  MEAL_MAX_BACKUP_ITEMS,
} from './fieldLimits.js';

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

// True when a string has more than `limit` code points. Counting stops at
// limit + 1, so a very long string costs no more than a short one.
function isOver(value, limit) {
  return countCodePoints(value, limit + 1) > limit;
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

const INGREDIENT_TEXT_FIELDS = ['name', 'productUrl', 'store', 'barcode', 'notes'];
const TRIMMED_TEXT_FIELDS = new Set(['name', 'productUrl', 'store', 'barcode']);
export const INGREDIENT_NUMBER_FIELDS = [
  'servingSizeQuantity',
  'servingsPerContainer',
  'caloriesPerServing',
  'proteinPerServing',
  'carbsPerServing',
  'fatPerServing',
  'servingsUsed',
  'price',
];

// A pantry item has every meal ingredient number field except the amount a meal uses.
export const PANTRY_NUMBER_FIELDS = INGREDIENT_NUMBER_FIELDS.filter((field) => field !== 'servingsUsed');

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

function isAllWhitespace(value) {
  for (let i = 0; i < value.length; i += 1) {
    if (!WHITESPACE_CHAR.test(value[i])) return false;
  }
  return true;
}

// A number field left empty: missing, null, '' or only whitespace.
function isBlank(value) {
  return value === undefined || value === null || (typeof value === 'string' && isAllWhitespace(value));
}

// A unit left empty: missing, null or ''. A whitespace-only unit stays invalid.
function isMissing(value) {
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

// The length limit of each meal ingredient string field, and whether it is
// measured after trimming (as buildMealIngredient stores it) or as sent.
const INGREDIENT_LENGTH_LIMITS = [
  ['name', INGREDIENT_NAME_MAX_LENGTH, true],
  ['productUrl', PRODUCT_URL_MAX_LENGTH, true],
  ['store', STORE_MAX_LENGTH, true],
  ['barcode', INGREDIENT_BARCODE_MAX_LENGTH, true],
  ['notes', INGREDIENT_NOTES_MAX_LENGTH, false],
  ['servingSize', INGREDIENT_SERVING_SIZE_TEXT_MAX_LENGTH, false],
  ['id', INGREDIENT_ID_MAX_LENGTH, false],
  ['sourceIngredientId', INGREDIENT_ID_MAX_LENGTH, false],
];

/**
 * Check the type of every text, number and unit field on one meal ingredient,
 * then the length of every string field.
 *
 * Length errors name the ingredient by its 1-based position, never by its
 * (possibly oversized) name.
 *
 * @param {object} ingredient - A plain-object ingredient from the request body
 * @param {number} position - 1-based position of the ingredient in the meal
 * @returns {string | null} Error message, or null when every field is valid
 */
function findInvalidIngredientField(ingredient, position) {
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
  if (!isMissing(unit) && !MEAL_UNITS.includes(unit)) {
    return `Invalid unit for ingredient: ${ingredientLabel(ingredient)}`;
  }

  for (const [field, limit, trimmed] of INGREDIENT_LENGTH_LIMITS) {
    const value = ingredient[field];
    if (typeof value === 'string' && isOver(trimmed ? value.trim() : value, limit)) {
      return `${field} must be ${limit} characters or fewer for ingredient ${position}`;
    }
  }

  return null;
}

// A MongoDB ObjectId as a string: 24 hex characters.
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

function isObjectIdString(value) {
  return typeof value === 'string' && OBJECT_ID_PATTERN.test(value);
}

/**
 * Check the item links on one meal ingredient: the primary itemId and the
 * ordered backupItemIds. Rows saved before items were linked have neither.
 *
 * @param {object} ingredient - A plain-object ingredient from the request body
 * @param {number} position - 1-based position of the ingredient in the meal
 * @returns {string | null} Error message, or null when the links are valid
 */
function findInvalidItemReference(ingredient, position) {
  const { itemId, backupItemIds } = ingredient;

  if (!isMissing(itemId) && !isObjectIdString(itemId)) {
    return `Invalid itemId for ingredient ${position}`;
  }

  if (backupItemIds === undefined || backupItemIds === null) return null;

  if (!Array.isArray(backupItemIds)) {
    return `Invalid backup items for ingredient ${position}`;
  }
  if (backupItemIds.length > MEAL_MAX_BACKUP_ITEMS) {
    return `At most ${MEAL_MAX_BACKUP_ITEMS} backup items for ingredient ${position}`;
  }
  if (!backupItemIds.every(isObjectIdString)) {
    return `Invalid backup item for ingredient ${position}`;
  }
  if (backupItemIds.length > 0 && isMissing(itemId)) {
    return `Backup items need a primary item for ingredient ${position}`;
  }
  if (new Set(backupItemIds).size !== backupItemIds.length) {
    return `Duplicate backup item for ingredient ${position}`;
  }
  if (backupItemIds.includes(itemId)) {
    return `A backup item cannot be the primary item for ingredient ${position}`;
  }

  return null;
}

function isPositiveNumber(value) {
  return toFiniteNumber(value) > 0;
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

  if (isOver(mealData.name.trim(), MEAL_NAME_MAX_LENGTH)) {
    return `Meal name must be ${MEAL_NAME_MAX_LENGTH} characters or fewer`;
  }

  if (!(toFiniteNumber(mealData.servingsPerMeal) > 0)) {
    return 'Servings per meal must be greater than 0';
  }

  if (!isTextField(mealData.notes)) {
    return 'Meal notes must be text';
  }

  if (typeof mealData.notes === 'string' && isOver(mealData.notes, MEAL_NOTES_MAX_LENGTH)) {
    return `Meal notes must be ${MEAL_NOTES_MAX_LENGTH} characters or fewer`;
  }

  if (Array.isArray(mealData.ingredients)) {
    if (mealData.ingredients.length > MEAL_MAX_INGREDIENTS) {
      return `A meal can have at most ${MEAL_MAX_INGREDIENTS} ingredients`;
    }

    if (!mealData.ingredients.every(isPlainObject)) {
      return 'Each ingredient must be an object';
    }

    for (let index = 0; index < mealData.ingredients.length; index += 1) {
      const fieldError = findInvalidIngredientField(mealData.ingredients[index], index + 1)
        ?? findInvalidItemReference(mealData.ingredients[index], index + 1);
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

  // The item links. The response-only keys backups and itemMissing are never
  // stored: like every other unknown key, they are not copied.
  if (typeof ingredient.itemId === 'string' && ingredient.itemId) {
    built.itemId = ingredient.itemId;
  }

  if (Array.isArray(ingredient.backupItemIds) && ingredient.backupItemIds.length) {
    built.backupItemIds = [...ingredient.backupItemIds];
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

  if (isOver(data.name.trim(), INGREDIENT_NAME_MAX_LENGTH)) {
    return `Ingredient name must be ${INGREDIENT_NAME_MAX_LENGTH} characters or fewer`;
  }

  // The other text fields are stored trimmed, notes as sent. A value that is not
  // a string is stored as '', so it is not measured.
  if (typeof data.brand === 'string' && isOver(data.brand.trim(), INGREDIENT_BRAND_MAX_LENGTH)) {
    return `brand must be ${INGREDIENT_BRAND_MAX_LENGTH} characters or fewer`;
  }

  if (typeof data.barcode === 'string' && isOver(data.barcode.trim(), INGREDIENT_BARCODE_MAX_LENGTH)) {
    return `barcode must be ${INGREDIENT_BARCODE_MAX_LENGTH} characters or fewer`;
  }

  if (typeof data.packageSize === 'string' && isOver(data.packageSize.trim(), INGREDIENT_PACKAGE_SIZE_MAX_LENGTH)) {
    return `packageSize must be ${INGREDIENT_PACKAGE_SIZE_MAX_LENGTH} characters or fewer`;
  }

  if (typeof data.store === 'string' && isOver(data.store.trim(), STORE_MAX_LENGTH)) {
    return `store must be ${STORE_MAX_LENGTH} characters or fewer`;
  }

  if (typeof data.notes === 'string' && isOver(data.notes, INGREDIENT_NOTES_MAX_LENGTH)) {
    return `notes must be ${INGREDIENT_NOTES_MAX_LENGTH} characters or fewer`;
  }

  if (typeof data.productUrl === 'string' && isOver(data.productUrl.trim(), PRODUCT_URL_MAX_LENGTH)) {
    return `productUrl must be ${PRODUCT_URL_MAX_LENGTH} characters or fewer`;
  }

  if (data.productUrl && typeof data.productUrl === 'string' && data.productUrl.trim()) {
    if (!isSafeHttpUrl(data.productUrl.trim())) {
      return 'Product URL must be a full http:// or https:// address';
    }
  }

  for (const field of PANTRY_NUMBER_FIELDS) {
    if (!isNonNegativeNumberField(data[field])) {
      return `${field} must be a number of 0 or more`;
    }
  }

  if (!isBlank(data.density) && !isPositiveNumber(data.density)) {
    return 'density must be a number greater than 0';
  }

  if (!isMissing(data.servingSizeUnit) &&!MEAL_UNITS.includes(data.servingSizeUnit)) {
    return `servingSizeUnit must be one of: ${MEAL_UNITS.join(', ')}`;
  }

  return null;
}

function numberOrNull(value) {
  if (isBlank(value)) return null;
  const numeric = toFiniteNumber(value);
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
    packageSize: typeof data.packageSize === 'string' ? data.packageSize.trim() : '',
    servingSizeQuantity: numberOrNull(data.servingSizeQuantity),
    servingSizeUnit: MEAL_UNITS.includes(data.servingSizeUnit) ? data.servingSizeUnit : 'serving',
    servingsPerContainer: numberOrNull(data.servingsPerContainer),
    caloriesPerServing: numberOrNull(data.caloriesPerServing),
    proteinPerServing: numberOrNull(data.proteinPerServing),
    carbsPerServing: numberOrNull(data.carbsPerServing),
    fatPerServing: numberOrNull(data.fatPerServing),
    price: numberOrNull(data.price),
    productUrl: typeof data.productUrl === 'string' ? data.productUrl.trim() : '',
    store: typeof data.store === 'string' ? data.store.trim() : '',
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
    if (!isNonNegativeNumberField(data[field])) {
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

/**
 * Say what is wrong with the ?gtin query of GET /api/product.
 * An 8-digit code is read as EAN-8: the scanner expands UPC-E before it asks.
 *
 * @param {unknown} value - The raw query value
 * @returns {string | null} An error message, or null for a valid code
 */
export function validateGtinQuery(value) {
  if (typeof value !== 'string' || !/^\d+$/.test(value) || ![8, 12, 13, 14].includes(value.length)) {
    return 'Enter a barcode of 8, 12, 13 or 14 digits.';
  }
  if (!hasValidCheckDigit(value)) {
    return `The check digit of ${value} is wrong. Check the number on the package and try again.`;
  }
  return null;
}

/**
 * Say what is wrong with the ?zip query of the Kroger store search.
 *
 * @param {unknown} value - The raw query value
 * @returns {string | null} An error message, or null for a 5-digit ZIP code
 */
export function validateZipQuery(value) {
  return typeof value === 'string' && /^\d{5}$/.test(value) ? null : 'Enter a 5-digit ZIP code';
}

/**
 * Say what is wrong with the ?upc and ?locationId queries of the Kroger
 * price lookup.
 *
 * @param {unknown} upc - The raw upc query value
 * @param {unknown} locationId - The raw locationId query value
 * @returns {string | null} An error message, or null when both are usable
 */
export function validateKrogerPriceQuery(upc, locationId) {
  if (!isPlausibleBarcode(upc)) {
    return 'Enter a barcode of 8 to 14 digits.';
  }
  if (typeof locationId !== 'string' || !/^[A-Za-z0-9]{1,20}$/.test(locationId)) {
    return 'Enter a Kroger store id of 1 to 20 letters or digits.';
  }
  return null;
}
