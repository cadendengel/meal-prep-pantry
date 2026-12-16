/**
 * Shared request validation helpers for the API routes.
 */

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

  if (trimmed.length > USER_NAME_MAX_LENGTH) {
    return `Name must be ${USER_NAME_MAX_LENGTH} characters or fewer`;
  }

  return null;
}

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

  if (!mealData.servingsPerMeal || mealData.servingsPerMeal <= 0) {
    return 'Servings per meal must be greater than 0';
  }

  return findInvalidIngredientUrl(mealData.ingredients)
    ?? findInvalidIngredientDensity(mealData.ingredients);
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
    notes: mealData.notes || '',
    servingSize: mealData.servingSize ?? null,
    servingUnit: mealData.servingUnit || 'g',
    servingSizeUsesDensity: mealData.servingSizeUsesDensity === true,
    servingsPerMeal: mealData.servingsPerMeal,
    ingredients: Array.isArray(mealData.ingredients) ? mealData.ingredients : [],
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
    servingSizeUnit: data.servingSizeUnit || 'serving',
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
