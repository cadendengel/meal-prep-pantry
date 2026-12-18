/**
 * Shared name ordering for pantry lists, so the order after an add, an edit
 * and a reload is always the same.
 */

/**
 * Compare two items by name, ignoring case at the first level. A missing or
 * non-string name counts as the empty string. The locale is fixed so the
 * order does not depend on the browser.
 *
 * @param {{ name?: unknown } | null | undefined} a - First item
 * @param {{ name?: unknown } | null | undefined} b - Second item
 * @returns {number} Negative, zero or positive, as for Array.prototype.sort
 */
export function compareByName(a, b) {
  return nameOf(a).localeCompare(nameOf(b), 'en');
}

/**
 * Sort items by name without changing the input.
 *
 * @param {Array<{ name?: unknown }>} items - Items to sort
 * @returns {Array} A new sorted array; [] when items is not an array
 */
export function sortByName(items) {
  return Array.isArray(items) ? [...items].sort(compareByName) : [];
}

function nameOf(item) {
  const name = item?.name;
  return typeof name === 'string' ? name : '';
}
