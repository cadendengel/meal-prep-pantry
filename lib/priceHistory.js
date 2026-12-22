import { itemStore } from '../src/utils/nutritionParser.js';

/**
 * The dated prices an item was saved with, oldest first:
 * [{ store, price, date }]. Only the server writes it.
 */

export const PRICE_HISTORY_MAX_ENTRIES = 200;

/**
 * Add a saved price to an item's history. A price equal to the store's latest
 * entry from the same day is not repeated.
 *
 * @param {unknown} history - Stored history; anything but an array counts as empty
 * @param {{store: string, price: unknown, date: string}} entry - Store name ('' for none),
 *   price and YYYY-MM-DD date
 * @returns {Array} A new array of at most PRICE_HISTORY_MAX_ENTRIES entries, the oldest dropped
 */
export function appendPrice(history, { store, price, date }) {
  const entries = Array.isArray(history) ? [...history] : [];

  if (Number.isFinite(price) && price >= 0) {
    const latest = entries.findLast((entry) => entry?.store === store);
    if (!latest || latest.price !== price || latest.date !== date) {
      entries.push({ store, price, date });
    }
  }

  return entries.slice(-PRICE_HISTORY_MAX_ENTRIES);
}

/**
 * The history to store when an item is saved: its price added under its store
 * and today's UTC date.
 *
 * @param {unknown} history - The item's stored history, never the client's
 * @param {object} fields - The fields being saved, from buildIngredientFields
 * @returns {Array} The new history
 */
export function recordSavedPrice(history, fields) {
  return appendPrice(history, {
    store: itemStore(fields) ?? '',
    price: fields.price,
    date: new Date().toISOString().slice(0, 10),
  });
}
