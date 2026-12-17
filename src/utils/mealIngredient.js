import { generateId } from './mealCalc.js';
import { knownUnit } from './units.js';

/**
 * Every field a meal ingredient shares with a pantry item, with its blank value.
 * A new field goes here and in lib/validation.js, which the tests compare.
 */
export const INGREDIENT_DEFAULTS = Object.freeze({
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
  price: null,
  notes: '',
  density: null,
});

/** A new, empty meal ingredient row. */
export function blankIngredient() {
  return {
    id: generateId(),
    ...INGREDIENT_DEFAULTS,
    servingsUsed: null,
  };
}

/**
 * Copy a pantry item into a meal ingredient.
 *
 * The values are copied, not linked. A later edit to the pantry item does
 * not change this meal.
 */
export function fromPantry(item) {
  const copied = {};
  for (const [field, blank] of Object.entries(INGREDIENT_DEFAULTS)) {
    // Text falls back on any falsy value. Numbers keep 0.
    copied[field] = typeof blank === 'string' ? item[field] || blank : item[field] ?? blank;
  }

  return {
    id: generateId(),
    sourceIngredientId: item.id,
    ...copied,
    // Not the blank value: a stored unit that is missing or unknown is a count.
    servingSizeUnit: knownUnit(item.servingSizeUnit),
    servingsUsed: null,
  };
}
