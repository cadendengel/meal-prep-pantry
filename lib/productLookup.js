/**
 * Server-side product lookup by GTIN, through a shared products cache.
 *
 * The sources are asked in order: Open Food Facts, USDA FoodData Central
 * (only when FDC_API_KEY is set) and UPCitemdb's free trial (at most 6 calls a
 * minute and 100 a day across all users, counted in the rateLimits
 * collection). The first product with nutrition wins; see lookupProduct.
 *
 * Cache documents in the products collection, shared by all users:
 *   {_id: gtin14, product (Product or null), source, reason, fetchedAt: Date}
 * A product is fresh for 30 days and a not-found for 1 day. 'unavailable'
 * answers are never stored. Documents saved by older versions may lack
 * fields, so everything read from the cache goes through normalizeProduct.
 */

import { toIngredient, FIELDS } from '../src/utils/foodFacts.js';
import { lookupCode, normalizeGtin } from './gtin.js';
import { consumeWindow } from './rateLimitStore.js';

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
const USER_AGENT = 'MealPrepPantry/0.0.1';

// UPCitemdb's free trial plan: 6 lookups a minute and 100 a day, shared by
// every user and instance.
export const UPCITEMDB_LIMITS = [
  { key: 'upcitemdb:minute', max: 6, windowMs: 60 * 1000, label: 'minute' },
  { key: 'upcitemdb:day', max: 100, windowMs: 24 * 60 * 60 * 1000, label: 'day' },
];

// Test-only overrides of those maximums, by window label.
const UPCITEMDB_MAX_ENV = { minute: 'UPCITEMDB_MAX_PER_MINUTE', day: 'UPCITEMDB_MAX_PER_DAY' };

// A window's maximum, read at request time. The override counts only when it
// is a positive whole number and UPCITEMDB_API_BASE points somewhere else, so
// a limit variable alone never exceeds the free plan.
function upcMax({ label, max }) {
  if (!process.env.UPCITEMDB_API_BASE?.trim()) return max;
  const value = process.env[UPCITEMDB_MAX_ENV[label]]?.trim() ?? '';
  return /^\d+$/.test(value) && Number(value) > 0 ? Number(value) : max;
}

// Returned by a source's fetch when it did not run (no key, no counters).
// It is neither a product, a not-found nor a failure.
const SKIPPED = Symbol('skipped');

// Read at request time, so tests can set it after import.
function apiBase(envName, fallback) {
  const base = process.env[envName]?.trim() || fallback;
  return base.replace(/\/+$/, '');
}

// The code to send to UPCitemdb and FoodData Central: the 12-digit UPC-A when
// the GTIN-14 starts with 00, the 13-digit EAN when it starts with 0, else
// all 14 digits (an EAN-13 would drop the indicator digit).
function upcCode(gtin14) {
  if (gtin14.startsWith('00')) return gtin14.slice(2);
  if (gtin14.startsWith('0')) return gtin14.slice(1);
  return gtin14;
}

// Remove a secret (raw or URL-encoded) and any api_key query parameter from a text.
function redact(message, secret) {
  let value = String(message ?? '').replace(/api_key=[^&\s"'<>]*/gi, '[redacted]');
  for (const form of secret ? [secret, encodeURIComponent(secret)] : []) {
    value = value.split(form).join('[redacted]');
  }
  return value;
}

const fdcKey = () => process.env.FDC_API_KEY?.trim() || '';

/**
 * Fetch JSON with a time limit. A timeout, a network error, invalid JSON,
 * 429 or any non-OK status other than 404 throws; 404 returns null.
 *
 * AbortController with setTimeout (not AbortSignal.timeout), so fake timers
 * can test it. The body read stays inside the time limit.
 */
async function fetchJson(url, { fetchImpl, headers, notFoundStatuses = [404] }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, { headers, signal: controller.signal });
    if (notFoundStatuses.includes(response.status)) return null;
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
    const url = `${apiBase('OFF_API_BASE', 'https://world.openfoodfacts.org')}/api/v2/product/${lookupCode(gtin14)}.json?fields=${FIELDS}`;
    const data = await fetchJson(url, { fetchImpl, headers: { 'User-Agent': USER_AGENT } });
    const raw = data?.product;
    if (data?.status !== 1 || !raw || typeof raw !== 'object') return null;
    return { ...toIngredient(raw), imageUrl: raw.image_front_small_url, packageSize: raw.quantity };
  },
};

const isHttpsUrl = (value) => typeof value === 'string' && /^https:\/\/\S+$/i.test(value.trim());
const text = (value) => (typeof value === 'string' ? value.trim() : '');
const numberOrNull = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

// FoodData Central nutrient numbers: energy (kcal), protein, carbohydrate, total fat.
const FDC_NUTRIENTS = { calories: 1008, protein: 1003, carbs: 1005, fat: 1004 };

// A Branded food's barcode as a GTIN-14, or null. gtinUpc is usually 12
// digits; one with a bad check digit is still compared, zero-padded.
function fdcGtin(gtinUpc) {
  const digits = String(gtinUpc ?? '').trim();
  if (!/^\d{1,14}$/.test(digits)) return null;
  return normalizeGtin(digits) ?? digits.padStart(14, '0');
}

// The value of one nutrient in a food's foodNutrients list (search results
// use nutrientId and value; food details use nutrient.id and amount).
function fdcNutrient(foodNutrients, id) {
  if (!Array.isArray(foodNutrients)) return null;
  for (const entry of foodNutrients) {
    if (!entry || typeof entry !== 'object') continue;
    const entryId = Number(entry.nutrientId ?? entry.nutrient?.id);
    if (entryId !== id) continue;
    const value = numberOrNull(entry.value) ?? numberOrNull(entry.amount);
    if (value !== null) return value;
  }
  return null;
}

/**
 * Map a FoodData Central Branded food into product fields. Branded values are
 * per 100 g (or ml); they are scaled to the serving when the serving is in
 * grams or millilitres.
 */
function mapFdcFood(food) {
  const per100 = Object.fromEntries(
    Object.entries(FDC_NUTRIENTS).map(([name, id]) => [name, fdcNutrient(food.foodNutrients, id)]),
  );
  const unit = /^(g|grm)$/i.test(text(food.servingSizeUnit)) ? 'g'
    : /^(ml|mlt)$/i.test(text(food.servingSizeUnit)) ? 'ml' : '';
  const servingSize = numberOrNull(food.servingSize);
  const perServing = unit !== '' && servingSize !== null && servingSize > 0;
  const scale = (value) => (value === null ? null : Math.round((value * servingSize) / 100 * 10) / 10);
  const values = perServing
    ? Object.fromEntries(Object.entries(per100).map(([name, value]) => [name, scale(value)]))
    : per100;

  return {
    name: text(food.description),
    brand: text(food.brandName) || text(food.brandOwner),
    servingSizeQuantity: perServing ? servingSize : 100,
    servingSizeUnit: perServing ? unit : 'g',
    caloriesPerServing: values.calories,
    proteinPerServing: values.protein,
    carbsPerServing: values.carbs,
    fatPerServing: values.fat,
    perServingSource: perServing ? 'serving' : '100g',
    density: null,
    imageUrl: '',
    packageSize: text(food.packageWeight),
  };
}

const fdcSource = {
  id: 'usda',
  label: 'USDA FoodData Central',
  /**
   * Search Branded Foods for the barcode. Skipped without FDC_API_KEY. The
   * key is in the URL, so no error from here carries the URL, the original
   * error or its cause: only a redacted message.
   */
  async fetch(gtin14, { fetchImpl }) {
    const key = fdcKey();
    if (!key) return SKIPPED;
    const base = apiBase('FDC_API_BASE', 'https://api.nal.usda.gov');
    const url = `${base}/fdc/v1/foods/search?query=${upcCode(gtin14)}&dataType=Branded&pageSize=5`
      + `&api_key=${encodeURIComponent(key)}`;
    let data;
    try {
      data = await fetchJson(url, { fetchImpl, headers: { Accept: 'application/json', 'User-Agent': USER_AGENT } });
    } catch (error) {
      const safe = new Error(`FoodData Central ${redact(error?.message, key)}`);
      if (error?.name === 'AbortError') safe.name = 'AbortError';
      throw safe;
    }
    const foods = Array.isArray(data?.foods) ? data.foods : [];
    const food = foods.find((f) => f && typeof f === 'object' && fdcGtin(f.gtinUpc) === gtin14);
    return food ? mapFdcFood(food) : null;
  },
};

class LimitReached extends Error {
  constructor(label) {
    super(`limit reached for this ${label}`);
    this.name = 'LimitReached';
  }
}

const upcSource = {
  id: 'upcitemdb',
  label: 'UPCitemdb',
  /**
   * UPCitemdb's free trial: name, brand, image and package size, no
   * nutrition. Each call is counted first against the minute window, then
   * the day window; when either is full the call is not made and this throws
   * (so the lookup counts as unavailable and a not-found is not cached).
   * Skipped when no rateLimits collection is given.
   */
  async fetch(gtin14, { fetchImpl, rateLimits, now }) {
    if (!rateLimits) return SKIPPED;
    const nowMs = (now instanceof Date ? now : new Date()).getTime();
    for (const limit of UPCITEMDB_LIMITS) {
      const { key, windowMs, label } = limit;
      const { limited } = await consumeWindow(rateLimits, key, { max: upcMax(limit), windowMs, now: nowMs });
      if (limited) throw new LimitReached(label);
    }
    const url = `${apiBase('UPCITEMDB_API_BASE', 'https://api.upcitemdb.com')}/prod/trial/lookup?upc=${upcCode(gtin14)}`;
    // 400 is UPCitemdb's INVALID_UPC: a code it does not know.
    const data = await fetchJson(url, {
      fetchImpl, headers: { Accept: 'application/json', 'User-Agent': USER_AGENT }, notFoundStatuses: [400, 404],
    });
    const item = Array.isArray(data?.items) ? data.items[0] : null;
    if (!item || typeof item !== 'object') return null;
    return {
      name: text(item.title),
      brand: text(item.brand),
      imageUrl: (Array.isArray(item.images) ? item.images.find(isHttpsUrl) : '') ?? '',
      packageSize: text(item.size),
      servingSizeQuantity: null,
      servingSizeUnit: '',
      caloriesPerServing: null,
      proteinPerServing: null,
      carbsPerServing: null,
      fatPerServing: null,
      density: null,
    };
  },
};

/** The sources in the order they are asked. */
export const SOURCES = [offSource, fdcSource, upcSource];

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

// A failure as one line of text: never the error object, whose stack, cause
// or URL could carry the FoodData Central key.
function describe(error) {
  if (error?.name === 'AbortError') return 'timed out';
  return redact(error?.message ?? error, fdcKey());
}

const FILLED_FIELDS = ['name', 'brand', 'imageUrl', 'packageSize'];

// Fill the target's empty name, brand, image and package size from the other
// products, the first non-empty value in source order.
function fill(target, products) {
  const product = { ...target };
  for (const field of FILLED_FIELDS) {
    if (product[field] !== '') continue;
    const other = products.find((p) => p !== target && p[field] !== '');
    if (other) product[field] = other[field];
  }
  return product;
}

/**
 * Ask the sources in order for a GTIN-14. The first product with nutrition
 * wins. A product without nutrition is kept while the later sources are
 * asked; when none has nutrition the first one found is returned. Either way
 * an empty name, brand, image or package size is filled from the other
 * products found. A skipped source (no key, no counters) is passed over.
 *
 * @param {string} gtin14 - A valid GTIN-14
 * @param {{fetchImpl?: Function, rateLimits?: object, now?: Date}} [options] - The fetch to use and the
 *   rateLimits collection that counts UPCitemdb calls (UPCitemdb is skipped without it)
 * @returns {Promise<{product: Product, source: string} | {product: null, reason: 'not_found' | 'unavailable'}>}
 *   'unavailable' when at least one source failed or was over its limit and none had the product
 */
export async function lookupProduct(gtin14, { fetchImpl = globalThis.fetch, rateLimits, now = new Date() } = {}) {
  let failed = false;
  const found = [];
  for (const source of SOURCES) {
    try {
      const result = await source.fetch(gtin14, { fetchImpl, rateLimits, now });
      if (result === SKIPPED || !result) continue;
      const product = normalizeProduct({ ...result, barcode: gtin14, source: source.id }, gtin14);
      found.push(product);
      if (product.hasNutrition) return { product: fill(product, found), source: source.id };
    } catch (error) {
      failed = true;
      console.error(`Product lookup: ${source.label} failed for ${gtin14}:`, describe(error));
    }
  }
  if (found.length > 0) return { product: fill(found[0], found), source: found[0].source };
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
 * @param {{collection: object, rateLimits?: object, fetchImpl?: Function, now?: Date}} options - The products
 *   collection, and the rateLimits collection for UPCitemdb's limits
 * @returns {Promise<{product: Product | null, source: string | null, cached: boolean, stale: boolean, reason: string | null}>}
 */
export async function getProduct(gtin14, { collection, rateLimits, fetchImpl, now = new Date() }) {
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

  const result = await lookupProduct(gtin14, { fetchImpl, rateLimits, now });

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
