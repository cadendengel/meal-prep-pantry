/**
 * Orders for the Items list. Pure, so the page and its tests share one
 * definition, and safe on records saved by older versions that miss fields.
 */
import { compareByName } from './sortByName.js';

/** The sort options in the order the page lists them. */
export const ITEM_SORTS = [
  { key: 'name-asc', label: 'Name A-Z' },
  { key: 'name-desc', label: 'Name Z-A' },
  { key: 'calories', label: 'Calories per serving (high to low)' },
  { key: 'protein', label: 'Protein per serving (high to low)' },
  { key: 'price', label: 'Price (low to high)' },
  { key: 'updated', label: 'Recently updated' },
];

export const DEFAULT_ITEM_SORT = 'name-asc';

/**
 * A finite number from a stored value, or null when there is none. Numbers
 * and non-blank numeric strings count; booleans, null, '' and NaN do not.
 */
function numberOf(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** The time of updatedAt, else createdAt, or null when neither parses. */
function timeOf(item) {
  for (const value of [item?.updatedAt, item?.createdAt]) {
    const t = value instanceof Date ? value.getTime()
      : typeof value === 'string' ? Date.parse(value)
        : NaN;
    if (Number.isFinite(t)) return t;
  }
  return null;
}

function hasName(item) {
  return typeof item?.name === 'string' && item.name.trim() !== '';
}

/**
 * Sort by a value read from each item. Items without a value go last, in
 * name order; ties are also broken by name, so the order is stable.
 *
 * @param {Array} items - Items to sort (not changed)
 * @param {(item: any) => number | null} read - The value, or null when missing
 * @param {1 | -1} direction - 1 for low to high, -1 for high to low
 */
function sortByValue(items, read, direction) {
  const withValue = [];
  const without = [];
  for (const item of items) {
    const value = read(item);
    if (value === null) without.push(item);
    else withValue.push({ item, value });
  }
  withValue.sort((a, b) => (a.value - b.value) * direction || compareByName(a.item, b.item));
  without.sort(compareByName);
  return [...withValue.map((e) => e.item), ...without];
}

function sortByNameKey(items, direction) {
  const named = items.filter(hasName);
  const unnamed = items.filter((i) => !hasName(i));
  named.sort((a, b) => compareByName(a, b) * direction);
  return [...named, ...unnamed];
}

/**
 * Sort items for the Items list without changing the input.
 *
 * @param {Array<object>} items - Saved items
 * @param {string} sortKey - One of the ITEM_SORTS keys; an unknown key sorts by name A-Z
 * @returns {Array<object>} A new array; [] when items is not an array
 */
export function sortItems(items, sortKey) {
  if (!Array.isArray(items)) return [];
  const list = [...items];
  switch (sortKey) {
    case 'name-desc':
      return sortByNameKey(list, -1);
    case 'calories':
      return sortByValue(list, (i) => numberOf(i?.caloriesPerServing), -1);
    case 'protein':
      return sortByValue(list, (i) => numberOf(i?.proteinPerServing), -1);
    case 'price':
      return sortByValue(list, (i) => numberOf(i?.price), 1);
    case 'updated':
      return sortByValue(list, timeOf, -1);
    default:
      return sortByNameKey(list, 1);
  }
}
