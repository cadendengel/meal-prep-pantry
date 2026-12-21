/**
 * Server-side product lookup by GTIN, through a shared products cache.
 *
 * The sources are asked in order and the first one with a product wins.
 * Open Food Facts is the only source for now; more are added to SOURCES.
 *
 * Cache documents in the products collection, shared by all users:
 *   {_id: gtin14, product (Product or null), source, reason, fetchedAt: Date}
 * A product is fresh for 30 days and a not-found for 1 day. 'unavailable'
 * answers are never stored. Documents saved by older versions may lack
 * fields, so everything read from the cache goes through normalizeProduct.
 */

import { toIngredient, FIELDS } from '../src/utils/foodFacts.js';
import { lookupCode } from './gtin.js';

/**
 * The product shape the API returns.
 *
 * @typedef {object} Product
 * @property {string} name - Product name, '' when the source has none
 * @property {string} brand - First brand, or ''
 * @property {string} barcode - The GTIN-14
 * @property {number | null} servingSizeQuantity - Serving amount (100 for per-100 values, null with no nutrition)
 * @property {string} servingSizeUnit - Serving unit such as 'g', 'ml' or 'serving'
 * @property {number | null} caloriesPerServing - kcal per serving
 * @property {number | null} proteinPerServing - Protein grams per serving
 * @property {number | null} carbsPerServing - Carbohydrate grams per serving
 * @property {number | null} fatPerServing - Fat grams per serving
 * @property {'serving' | '100g' | null} perServingSource - Whether the values were per serving or per 100; null when the product lists no nutrition
 * @property {number | null} density - Grams per millilitre, or null
 * @property {string} imageUrl - An https image URL, or ''
 * @property {string} packageSize - The package text such as '18 oz', or ''
 * @property {string} source - Source id, such as 'openfoodfacts'
 * @property {string} sourceLabel - Source name for people, such as 'Open Food Facts'
 * @property {boolean} hasNutrition - True when any of the four macros is a number
 */

export const PRODUCT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const NOT_FOUND_TTL_MS = 24 * 60 * 60 * 1000;
export const REQUEST_TIMEOUT_MS = 5000;
const DEFAULT_OFF_API_BASE = 'https://world.openfoodfacts.org';
const USER_AGENT = 'MealPrepPantry/0.0.1';

// Read at request time, so tests can set it after import.
function offApiBase() {
  const base = process.env.OFF_API_BASE?.trim() || DEFAULT_OFF_API_BASE;
  return base.replace(/\/+$/, '');
}

/**
 * Fetch JSON with a time limit. A timeout, a network error, invalid JSON,
 * 429 or any non-OK status other than 404 throws; 404 returns null.
 *
 * AbortController with setTimeout (not AbortSignal.timeout), so fake timers
 * can test it. The body read stays inside the time limit.
 */
async function fetchJson(url, { fetchImpl, headers }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, { headers, signal: controller.signal });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`returned ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

const offSource = {
  id: 'openfoodfacts',
  label: 'Open Food Facts',
  /**
   * @param {string} gtin14 - A GTIN-14
   * @param {{fetchImpl: Function}} options - The fetch to use
   * @returns {Promise<object | null>} Product fields (normalized by lookupProduct), or null when not found
   */
  async fetch(gtin14, { fetchImpl }) {
    const url = `${offApiBase()}/api/v2/product/${lookupCode(gtin14)}.json?fields=${FIELDS}`;
    const data = await fetchJson(url, { fetchImpl, headers: { 'User-Agent': USER_AGENT } });
    const raw = data?.product;
    if (data?.status !== 1 || !raw || typeof raw !== 'object') return null;
    return { ...toIngredient(raw), imageUrl: raw.image_front_small_url, packageSize: raw.quantity };
  },
};

/** The sources in the order they are asked. */
export const SOURCES = [offSource];

const isHttpsUrl = (value) => typeof value === 'string' && /^https:\/\/\S+$/i.test(value.trim());
const text = (value) => (typeof value === 'string' ? value.trim() : '');
const numberOrNull = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/**
 * Bring a product (fresh, or from a cache document of any age) into the
 * Product shape: missing strings become '', missing numbers null, and
 * hasNutrition is always recomputed.
 *
 * @param {unknown} p - Product-like object
 * @param {string} [gtin14] - The GTIN-14, used when barcode is missing
 * @returns {Product | null} The product, or null for a non-object
 */
export function normalizeProduct(p, gtin14) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;

  const source = text(p.source) || 'openfoodfacts';
  const known = SOURCES.find((s) => s.id === source);
  const product = {
    name: text(p.name),
    brand: text(p.brand),
    barcode: text(p.barcode) || gtin14 || '',
    servingSizeQuantity: numberOrNull(p.servingSizeQuantity),
    servingSizeUnit: text(p.servingSizeUnit),
    caloriesPerServing: numberOrNull(p.caloriesPerServing),
    proteinPerServing: numberOrNull(p.proteinPerServing),
    carbsPerServing: numberOrNull(p.carbsPerServing),
    fatPerServing: numberOrNull(p.fatPerServing),
    perServingSource: p.perServingSource === 'serving' ? 'serving' : (p.perServingSource === null ? null : '100g'),
    density: numberOrNull(p.density),
    imageUrl: isHttpsUrl(p.imageUrl) ? p.imageUrl.trim() : '',
    packageSize: text(p.packageSize),
    source,
    sourceLabel: known?.label ?? (text(p.sourceLabel) || source),
  };
  product.hasNutrition = [
    product.caloriesPerServing, product.proteinPerServing, product.carbsPerServing, product.fatPerServing,
  ].some((value) => value !== null);
  return product;
}

/**
 * Ask the sources in order for a GTIN-14.
 *
 * @param {string} gtin14 - A valid GTIN-14
 * @param {{fetchImpl?: Function, now?: Date}} [options] - The fetch to use
 * @returns {Promise<{product: Product, source: string} | {product: null, reason: 'not_found' | 'unavailable'}>}
 *   'unavailable' when at least one source failed and none had the product
 */
export async function lookupProduct(gtin14, { fetchImpl = globalThis.fetch } = {}) {
  let failed = false;
  for (const source of SOURCES) {
    try {
      const found = await source.fetch(gtin14, { fetchImpl });
      if (found) {
        const product = normalizeProduct({ ...found, barcode: gtin14, source: source.id }, gtin14);
        return { product, source: source.id };
      }
    } catch (error) {
      failed = true;
      console.error(`Product lookup: ${source.label} failed for ${gtin14}:`, error?.name === 'AbortError' ? 'timed out' : error);
    }
  }
  return { product: null, reason: failed ? 'unavailable' : 'not_found' };
}

// Milliseconds since fetchedAt; Infinity when missing or invalid.
function ageMs(fetchedAt, now) {
  const time = fetchedAt instanceof Date || typeof fetchedAt === 'string' || typeof fetchedAt === 'number'
    ? new Date(fetchedAt).getTime()
    : NaN;
  return Number.isFinite(time) ? now.getTime() - time : Infinity;
}

/**
 * Answer a GTIN-14 from the cache when fresh, otherwise from the sources,
 * storing found and not-found answers.
 *
 * @param {string} gtin14 - A valid GTIN-14
 * @param {{collection: object, fetchImpl?: Function, now?: Date}} options - The products collection
 * @returns {Promise<{product: Product | null, source: string | null, cached: boolean, stale: boolean, reason: string | null}>}
 */
export async function getProduct(gtin14, { collection, fetchImpl, now = new Date() }) {
  const doc = await collection.findOne({ _id: gtin14 });
  const cachedProduct = doc ? normalizeProduct(doc.product, gtin14) : null;

  if (doc) {
    const age = ageMs(doc.fetchedAt, now);
    const fresh = cachedProduct ? age < PRODUCT_TTL_MS : age < NOT_FOUND_TTL_MS;
    if (fresh && age >= 0) {
      return {
        product: cachedProduct,
        source: cachedProduct ? (text(doc.source) || cachedProduct.source) : null,
        cached: true,
        stale: false,
        reason: cachedProduct ? null : 'not_found',
      };
    }
  }

  const result = await lookupProduct(gtin14, { fetchImpl, now });

  if (result.reason === 'unavailable') {
    if (cachedProduct) {
      return {
        product: cachedProduct, source: text(doc.source) || cachedProduct.source, cached: true, stale: true, reason: null,
      };
    }
    return { product: null, source: null, cached: false, stale: false, reason: 'unavailable' };
  }

  const product = result.product ?? null;
  const source = result.source ?? null;
  const reason = product ? null : 'not_found';
  // An upsert keyed by _id: concurrent lookups of one GTIN leave one document.
  await collection.updateOne(
    { _id: gtin14 },
    { $set: { product, source, reason, fetchedAt: now } },
    { upsert: true },
  );
  return { product, source, cached: false, stale: false, reason };
}
