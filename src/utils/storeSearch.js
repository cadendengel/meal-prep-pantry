/**
 * Search links: open a store's own website search for an item.
 *
 * No store API is called; each link only opens the store's search results
 * page in the browser. `{q}` in a template is replaced by the encoded query.
 * The stores are the rows of docs/STORES.md that have a site search.
 */

import { isPlausibleBarcode } from './foodFacts.js';
import { getStoreFromUrl } from './nutritionParser.js';

const KROGER_PATH = '/search?query={q}';

const STORES = [
  { id: 'kroger', name: 'Kroger', searchUrl: `https://www.kroger.com${KROGER_PATH}` },
  { id: 'ralphs', name: 'Ralphs', searchUrl: `https://www.ralphs.com${KROGER_PATH}` },
  { id: 'fred-meyer', name: 'Fred Meyer', searchUrl: `https://www.fredmeyer.com${KROGER_PATH}` },
  { id: 'king-soopers', name: 'King Soopers', searchUrl: `https://www.kingsoopers.com${KROGER_PATH}` },
  { id: 'frys', name: "Fry's", searchUrl: `https://www.frysfood.com${KROGER_PATH}` },
  { id: 'smiths', name: "Smith's", searchUrl: `https://www.smithsfoodanddrug.com${KROGER_PATH}` },
  { id: 'qfc', name: 'QFC', searchUrl: `https://www.qfc.com${KROGER_PATH}` },
  { id: 'harris-teeter', name: 'Harris Teeter', searchUrl: `https://www.harristeeter.com${KROGER_PATH}` },
  { id: 'dillons', name: 'Dillons', searchUrl: `https://www.dillons.com${KROGER_PATH}` },
  { id: 'marianos', name: "Mariano's", searchUrl: `https://www.marianos.com${KROGER_PATH}` },
  { id: 'walmart', name: 'Walmart', searchUrl: 'https://www.walmart.com/search?q={q}' },
  { id: 'target', name: 'Target', searchUrl: 'https://www.target.com/s?searchTerm={q}' },
  { id: 'heb', name: 'H-E-B', searchUrl: 'https://www.heb.com/search/?q={q}' },
  // costco.com/CatalogSearch?keyword= redirects here.
  { id: 'costco', name: 'Costco', searchUrl: 'https://www.costco.com/s?keyword={q}' },
  // samsclub.com/s/{q} redirects here.
  { id: 'sams-club', name: "Sam's Club", searchUrl: 'https://www.samsclub.com/search?q={q}' },
  { id: 'amazon', name: 'Amazon', searchUrl: 'https://www.amazon.com/s?k={q}' },
  { id: 'whole-foods', name: 'Whole Foods', searchUrl: 'https://www.wholefoodsmarket.com/grocery/search?k={q}' },
  { id: 'safeway', name: 'Safeway', searchUrl: 'https://www.safeway.com/shop/search-results.html?q={q}' },
  { id: 'vons', name: 'Vons', searchUrl: 'https://www.vons.com/shop/search-results.html?q={q}' },
  { id: 'albertsons', name: 'Albertsons', searchUrl: 'https://www.albertsons.com/shop/search-results.html?q={q}' },
  { id: 'aldi', name: 'Aldi', searchUrl: 'https://www.aldi.us/store/aldi/s?k={q}' },
  { id: 'publix', name: 'Publix', searchUrl: 'https://www.publix.com/search?searchTerm={q}' },
  { id: 'trader-joes', name: "Trader Joe's", searchUrl: 'https://www.traderjoes.com/home/search?q={q}&global=yes' },
  { id: 'sprouts', name: 'Sprouts', searchUrl: 'https://shop.sprouts.com/store/sprouts/s?k={q}' },
  { id: 'wegmans', name: 'Wegmans', searchUrl: 'https://www.wegmans.com/shop/search?query={q}' },
  { id: 'meijer', name: 'Meijer', searchUrl: 'https://www.meijer.com/shopping/search.html?text={q}' },
];

/** Every store with a search link, sorted by name. */
export const SEARCH_STORES = Object.freeze(
  STORES.sort((a, b) => a.name.localeCompare(b.name)).map((store) => Object.freeze(store)),
);

const BY_ID = new Map(SEARCH_STORES.map((store) => [store.id, store]));

/**
 * Report whether a value is the id of a store in SEARCH_STORES.
 *
 * @param {unknown} id - Candidate id
 * @returns {boolean} True for a known store id
 */
export function isSearchStoreId(id) {
  return typeof id === 'string' && BY_ID.has(id);
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Build the link to a store's search results for an item.
 *
 * @param {string} storeId - An id from SEARCH_STORES
 * @param {{barcode?: string, brand?: string, name?: string}} [item] - The item
 * @param {'name' | 'barcode'} [mode] - Search by brand and name, or by barcode
 * @returns {string | null} The URL, or null for an unknown store or an empty query
 */
export function buildStoreSearchUrl(storeId, item = {}, mode = 'name') {
  const store = isSearchStoreId(storeId) ? BY_ID.get(storeId) : null;
  if (!store) return null;
  const fields = item !== null && typeof item === 'object' ? item : {};
  let query = '';
  if (mode === 'barcode') {
    query = isPlausibleBarcode(fields.barcode) ? fields.barcode.trim() : '';
  } else if (mode === 'name') {
    query = [text(fields.brand), text(fields.name)].filter(Boolean).join(' ');
  }
  if (!query) return null;
  return store.searchUrl.replace('{q}', encodeURIComponent(query));
}

function normalize(name) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * The search store a Product URL belongs to.
 *
 * Names are compared without case or punctuation, so heb.com ('HEB')
 * matches 'H-E-B'.
 *
 * @param {unknown} url - A saved Product URL
 * @returns {string | null} A SEARCH_STORES id, or null
 */
export function storeIdFromUrl(url) {
  const storeName = getStoreFromUrl(url);
  if (!storeName) return null;
  const wanted = normalize(storeName);
  const match = SEARCH_STORES.find((store) => normalize(store.name) === wanted);
  return match ? match.id : null;
}
