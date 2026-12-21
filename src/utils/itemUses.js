/**
 * Wording for the meals that use an item: the item view's used-in list and
 * the delete confirmation.
 */
import { mealsUsingItem } from '../../lib/mealItems.js';
import { sortByName } from './sortByName.js';
import { displayText } from './mealCalc.js';

/** How many meal names the delete confirmation lists before 'and N more'. */
export const ITEM_USES_NAME_LIMIT = 5;

/**
 * The meals that use an item, sorted by name, so the order does not depend
 * on which meal was updated last.
 *
 * @param {Array} meals - The user's meals
 * @param {string} itemId - The item's id
 * @returns {Array<{id: string, name: string, role: 'primary' | 'backup'}>}
 */
export function itemUses(meals, itemId) {
  return sortByName(mealsUsingItem(meals, itemId));
}

/**
 * A meal name that is safe to render.
 *
 * @param {*} name - Stored meal name
 * @returns {string} The name, or 'Untitled meal' when it is not a non-blank string
 */
export function mealName(name) {
  return displayText(name) ?? 'Untitled meal';
}

/**
 * 'Used in 1 meal' or 'Used in N meals'.
 *
 * @param {number} count - Number of meals
 * @returns {string} The label
 */
export function usedInLabel(count) {
  return `Used in ${count} ${count === 1 ? 'meal' : 'meals'}`;
}

/**
 * The delete confirmation message for an item.
 *
 * @param {string} name - The item's name
 * @param {Array<{name: *}>} uses - From itemUses
 * @returns {string} The message
 */
export function itemDeleteMessage(name, uses) {
  const question = `Delete "${name}"?`;
  const list = Array.isArray(uses) ? uses : [];
  if (list.length === 0) return question;

  const names = list.slice(0, ITEM_USES_NAME_LIMIT).map((use) => mealName(use?.name)).join(', ');
  const rest = list.length - ITEM_USES_NAME_LIMIT;
  const more = rest > 0 ? ` and ${rest} more` : '';
  return `${question} ${usedInLabel(list.length)}: ${names}${more}. `
    + "Those meals will keep this item's last saved values.";
}
