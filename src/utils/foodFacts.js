/**
 * Barcode lookup and the Open Food Facts product mapping.
 *
 * lookupBarcode asks the app's server (GET /api/product), which looks the
 * code up in Open Food Facts and other free product databases. A database
 * is more accurate than OCR for packaged groceries, because the values are
 * transcribed rather than read from a photograph.
 *
 * toIngredient and FIELDS are used by the server (lib/productLookup.js).
 * Open Food Facts reports nutrition per 100 g or per 100 ml, and sometimes
 * also per serving. Per-serving values are preferred when present, because
 * the rest of the app works in servings.
 */

import { densityFromServing, servingAmounts, isPlausibleDensity, parseServingSize, dimensionOf, isCountUnit } from './units.js';
import { normalizeGtin } from '../../lib/gtin.js';
import { lookupProduct } from './api.js';

export { parseServingSize };

export const UNAVAILABLE_MESSAGE = 'The product databases could not be reached. Try again, or enter the values by hand.';
export const FIELDS = 'product_name,brands,serving_size,serving_quantity,quantity,nutriments,code,serving_quantity_unit,nutrition_data_per,image_front_small_url';

/**
 * Report whether a string looks like a product barcode.
 *
 * @param {string} value - Candidate barcode
 * @returns {boolean} True for 8 to 14 digits
 */
export function isPlausibleBarcode(value) {
  return typeof value === 'string' && /^\d{8,14}$/.test(value.trim());
}

/**
 * Say what is wrong with a barcode before it is looked up.
 *
 * @param {string} code - Candidate barcode
 * @returns {string | null} A message for the user, or null for a valid code
 */
export function barcodeProblem(code) {
  if (!isPlausibleBarcode(code)) {
    return 'That does not look like a barcode. Expect 8 to 14 digits.';
  }
  const trimmed = code.trim();
  if (![8, 12, 13, 14].includes(trimmed.length)) {
    return 'Enter a barcode of 8, 12, 13 or 14 digits.';
  }
  if (normalizeGtin(trimmed) === null) {
    return `The check digit of ${trimmed} is wrong. Check the number on the package and try again.`;
  }
  return null;
}

function firstNumber(...values) {
  for (const value of values) {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return numeric;
  }
  return null;
}

/**
 * Work out a density in grams per millilitre from a product's serving data.
 *
 * The serving_size string comes first ("1 cup (240g)"). When it gives only
 * a volume, a serving_quantity measured in grams completes it.
 *
 * @param {object} product - Product node from the API
 * @returns {number | null} Density rounded to 4 decimals, or null
 */
function productDensity(product) {
  let density = densityFromServing(product?.serving_size);

  if (density === null) {
    const { millilitres } = servingAmounts(product?.serving_size);
    const grams = Number(product?.serving_quantity);
    const unit = String(product?.serving_quantity_unit ?? '').trim().toLowerCase();
    if (millilitres > 0 && unit === 'g' && grams > 0) {
      const candidate = grams / millilitres;
      if (isPlausibleDensity(candidate)) density = candidate;
    }
  }

  return density === null ? null : Math.round(density * 1e4) / 1e4;
}

// A volume in the package text: "1 L", "500 mL", "75 cl", "1,5 l", "6x33cl".
// The "x" of a multipack follows a count or a space, not a word ("Box2l").
const VOLUME_QUANTITY = /(?:^|[^a-z0-9]|(?:\d|\b)x)\d+(?:[.,]\d+)?\s*(?:ml|cl|l)\b/i;

function cleanText(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

/**
 * Pick g or ml for a product whose values are per 100. The unit field
 * comes first, then nutrition_data_per, then the package text; g otherwise.
 *
 * @param {object} product - Product node from the API
 * @returns {'g' | 'ml'} Unit of the 100
 */
function per100Unit(product) {
  const unit = cleanText(product?.serving_quantity_unit);
  if (unit === 'ml' || unit === 'g') return unit;
  if (cleanText(product?.nutrition_data_per) === '100ml') return 'ml';
  if (typeof product?.quantity === 'string' && VOLUME_QUANTITY.test(product.quantity)) return 'ml';
  return 'g';
}

/**
 * Pick quantity and unit for a per-serving product. The serving_size text
 * comes first; serving_quantity with its unit is the fallback.
 *
 * @param {object} product - Product node from the API
 * @param {{quantity: number | null, unit: string | null}} serving - Parsed serving_size
 * @returns {{quantity: number | null, unit: string}} Serving amount and unit
 */
function perServingSize(product, serving) {
  if (serving.quantity != null) return { quantity: serving.quantity, unit: serving.unit || 'serving' };
  const unit = cleanText(product?.serving_quantity_unit);
  const known = dimensionOf(unit) !== null && !isCountUnit(unit);
  return { quantity: firstNumber(product?.serving_quantity), unit: known ? unit : 'serving' };
}

/**
 * Convert an Open Food Facts product into the app's ingredient shape.
 *
 * @param {object} product - Product node from the API
 * @returns {object} Ingredient fields, with nulls where data is missing
 */
export function toIngredient(product) {
  const n = product?.nutriments || {};
  const serving = parseServingSize(product?.serving_size);

  // Prefer per-serving values. Fall back to per-100g, and say so through
  // the serving size that comes back with it.
  const hasServingValues = firstNumber(n['energy-kcal_serving'], n.proteins_serving, n.carbohydrates_serving, n.fat_serving) !== null;

  const pick = (servingKey, hundredKey) => {
    const value = hasServingValues ? n[servingKey] : n[hundredKey];
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.round(numeric * 10) / 10 : null;
  };

  // A product with no nutriments at all gets no serving size and no source:
  // there are no values for a "per 100" to describe.
  // A zero counts (water is 0 everywhere): only a missing or non-numeric value does not.
  const hasHundredValues = [n['energy-kcal_100g'], n.proteins_100g, n.carbohydrates_100g, n.fat_100g]
    .some((value) => value != null && value !== '' && Number.isFinite(Number(value)));

  let size = { quantity: null, unit: per100Unit(product) };
  if (hasServingValues) size = perServingSize(product, serving);
  else if (hasHundredValues) size = { quantity: 100, unit: per100Unit(product) };
  const servingSizeQuantity = size.quantity;
  const servingSizeUnit = size.unit;

  return {
    name: (product?.product_name || '').trim(),
    brand: (product?.brands || '').split(',')[0].trim(),
    barcode: product?.code || '',
    servingSizeQuantity: Number.isFinite(servingSizeQuantity) ? servingSizeQuantity : null,
    servingSizeUnit,
    caloriesPerServing: pick('energy-kcal_serving', 'energy-kcal_100g'),
    proteinPerServing: pick('proteins_serving', 'proteins_100g'),
    carbsPerServing: pick('carbohydrates_serving', 'carbohydrates_100g'),
    fatPerServing: pick('fat_serving', 'fat_100g'),
    perServingSource: hasServingValues ? 'serving' : (hasHundredValues ? '100g' : null),
    density: productDensity(product),
  };
}

/**
 * Look a barcode up through the app's server (GET /api/product), which asks
 * Open Food Facts and other product databases and caches the answer.
 *
 * The request is abandoned after `timeoutMs`, so a server that never
 * answers cannot leave the caller waiting. The default leaves room for the
 * server to try three sources at 5 seconds each.
 *
 * @param {string} barcode - Product barcode (EAN-8, UPC-A, EAN-13 or GTIN-14)
 * @param {{signal?: AbortSignal, timeoutMs?: number}} [options] - Abort signal and time limit
 * @returns {Promise<object | null>} The product with a GTIN-14 barcode, or null when not found
 * @throws {Error} When the product databases could not be reached, or the lookup timed out
 */
export async function lookupBarcode(barcode, { signal, timeoutMs = 20000 } = {}) {
  const problem = barcodeProblem(barcode);
  if (problem) throw new Error(problem);

  const gtin = normalizeGtin(barcode);
  // One controller serves both the time limit and the caller's signal.
  // AbortSignal.any and AbortSignal.timeout are missing from older browsers.
  const controller = new AbortController();
  const abortForCaller = () => controller.abort(signal.reason);
  if (signal?.aborted) abortForCaller();
  else signal?.addEventListener('abort', abortForCaller);

  let timedOut = false;
  const timer = setTimeout(() => {
    if (controller.signal.aborted) return;
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let data;
  try {
    // The body read happens inside lookupProduct, so the time limit covers it.
    data = await lookupProduct(gtin, { signal: controller.signal });
  } catch (error) {
    if (timedOut) {
      throw new Error(
        `The product lookup did not answer within ${Math.round(timeoutMs / 1000)} seconds. Try again, or enter the values by hand.`
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abortForCaller);
  }

  if (!data?.product) {
    // An outage is not a "not found": the user should try again later.
    if (data?.reason === 'unavailable') throw new Error(UNAVAILABLE_MESSAGE);
    return null;
  }

  // One form for every barcode the app saves from a lookup: the GTIN-14.
  const product = { ...data.product, barcode: gtin };
  if (!product.name) {
    // A product with no name is not useful to show.
    product.name = `Barcode ${barcode.trim()}`;
  }
  return product;
}
