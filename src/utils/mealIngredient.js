/**
 * The rows of a meal's ingredient list: a blank one, or a copy of a pantry item.
 */

import { generateId } from './mealCalc.js';
import { knownUnit } from './units.js';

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
 * Copy a pantry item into a meal ingredient.
 *
 * The values are copied, not linked. A later edit to the pantry item does
 * not change this meal.
 *
 * @param {object} item - Pantry item, possibly saved by an older version
 * @returns {object} A new ingredient that records the item it came from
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
    // Not the blank value: a stored unit that is missing or unknown is a count.
    servingSizeUnit: knownUnit(item.servingSizeUnit),
    servingsUsed: null,
  };
}
