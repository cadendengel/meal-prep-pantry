/**
 * The rows of a meal's ingredient list: a blank one, or a row linked to an item.
 */

import { generateId } from './mealCalc.js';
import { knownUnit } from './units.js';
import { sameBarcode } from '../../lib/gtin.js';

/**
 * Every field of a meal ingredient besides its ids, with its blank value.
 *
 * A new pantry field goes here, or fromPantry() does not copy it. It also goes
 * in lib/validation.js, which the tests compare.
 */
export const MEAL_INGREDIENT_DEFAULTS = Object.freeze({
  name: '',
  productUrl: '',
  barcode: '',
  servingSizeQuantity: null,
  servingSizeUnit: 'g',
  servingsPerContainer: null,
  caloriesPerServing: null,
  proteinPerServing: null,
  carbsPerServing: null,
  fatPerServing: null,
  servingsUsed: null,
  price: null,
  notes: '',
  density: null,
});

/**
 * Create an empty meal ingredient.
 *
 * @returns {object} A new ingredient with its own id
 */
export function blankIngredient() {
  return { id: generateId(), ...MEAL_INGREDIENT_DEFAULTS };
}

/**
 * Make a meal ingredient linked to an item.
 *
 * The row records the item in itemId, and the meals API returns the item's
 * current values for it, so a later edit to the item reaches this meal. The
 * copied fields are the snapshot the meal keeps if the item is deleted.
 *
 * @param {object} item - Item, possibly saved by an older version
 * @returns {object} A new ingredient linked to the item it came from
 */
export function fromPantry(item) {
  const copied = Object.fromEntries(
    Object.entries(MEAL_INGREDIENT_DEFAULTS).map(([field, blank]) => [
      field,
      // Text falls back on any falsy value. Numbers keep 0.
      typeof blank === 'string' ? item[field] || blank : item[field] ?? blank,
    ])
  );

  return {
    ...copied,
    id: generateId(),
    sourceIngredientId: item.id,
    itemId: item.id,
    // Not the blank value: a stored unit that is missing or unknown is a count.
    servingSizeUnit: knownUnit(item.servingSizeUnit),
    servingsUsed: null,
  };
}

/**
 * Find the pantry item a meal ingredient row should update.
 *
 * The item the row was copied from wins; failing that, the first item with
 * the same barcode. Never by name. Rows saved by older versions may have no
 * sourceIngredientId or barcode, or non-string ones.
 *
 * @param {object} ingredient - Meal ingredient row
 * @param {object[]} pantryItems - The user's pantry
 * @returns {object|null} The matching pantry item, or null
 */
export function findPantryMatch(ingredient, pantryItems) {
  const items = Array.isArray(pantryItems) ? pantryItems : [];

  const sourceId = ingredient?.sourceIngredientId;
  if (typeof sourceId === 'string' && sourceId !== '') {
    const byId = items.find((item) => item?.id === sourceId);
    if (byId) return byId;
  }

  const barcode = typeof ingredient?.barcode === 'string' ? ingredient.barcode.trim() : '';
  if (barcode !== '') {
    // sameBarcode: a 14-digit row from a lookup still matches an older 12 or 13 digit item.
    const byBarcode = items.find((item) => typeof item?.barcode === 'string' && sameBarcode(item.barcode, barcode));
    if (byBarcode) return byBarcode;
  }

  return null;
}

/**
 * A meal row's backup items for display, in order.
 *
 * Rows saved before backups existed have no backups array, and the list
 * keeps only entries with a string id.
 *
 * @param {object} ingredient - Meal ingredient row
 * @returns {Array<object>} The backups; empty when there are none
 */
export function rowBackups(ingredient) {
  return Array.isArray(ingredient?.backups)
    ? ingredient.backups.filter((b) => b && typeof b === 'object' && typeof b.id === 'string')
    : [];
}
