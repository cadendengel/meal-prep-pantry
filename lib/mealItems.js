// Links between meal ingredient rows and the user's items, shared by the API
// and the front end. Keep this file free of imports, so that Vite can bundle it.

// The item fields a linked row takes from its item. servingsUsed and notes
// stay the meal's own.
export const ITEM_FIELDS = [
  'name',
  'brand',
  'barcode',
  'servingSizeQuantity',
  'servingSizeUnit',
  'servingsPerContainer',
  'caloriesPerServing',
  'proteinPerServing',
  'carbsPerServing',
  'fatPerServing',
  'price',
  'productUrl',
  'store',
  'density',
];

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasItemId(row) {
  return typeof row.itemId === 'string' && row.itemId !== '';
}

// The units a meal row may hold: lib/validation.js MEAL_UNITS (a unit test
// keeps the two equal; this file has no imports).
export const MEAL_ROW_UNITS = ['g', 'oz', 'lb', 'ml', 'l', 'cup', 'tbsp', 'tsp', 'serving', 'slice', 'piece', 'item'];

// An old item record may lack a field: undefined is left out, so the row's
// own value stays. An item saved before unknown units were refused may hold
// any unit; it reads as 'serving', as fromPantry and the meal validator do,
// so a resolved row never carries a unit the meals API refuses.
export function itemValues(item) {
  const values = {};
  for (const field of ITEM_FIELDS) {
    if (item[field] !== undefined) values[field] = item[field];
  }
  if (values.servingSizeUnit !== undefined && !MEAL_ROW_UNITS.includes(values.servingSizeUnit)) {
    values.servingSizeUnit = 'serving';
  }
  return values;
}

/**
 * Overlay each linked row with its item's current fields and attach backups.
 *
 * A row with no itemId (every meal saved before items were linked) comes back
 * with its own fields and backups: []. A row whose item is gone keeps its
 * stored copy and gets itemMissing: true.
 *
 * @param {Array} ingredients - Stored meal ingredient rows
 * @param {Array} items - The user's items, each with a string id
 * @returns {Array} New row objects
 */
export function resolveMealIngredients(ingredients, items) {
  if (!Array.isArray(ingredients)) return [];

  const byId = new Map();
  if (Array.isArray(items)) {
    for (const item of items) {
      if (isObject(item) && typeof item.id === 'string') byId.set(item.id, item);
    }
  }

  return ingredients.map((row) => {
    if (!isObject(row)) return row;
    if (!hasItemId(row)) return { ...row, backups: [] };

    const { itemId, backupItemIds } = row;
    const backups = Array.isArray(backupItemIds)
      ? backupItemIds
        .filter((id) => id !== itemId && byId.has(id))
        .map((id) => ({ id, ...itemValues(byId.get(id)) }))
      : [];

    const item = byId.get(itemId);
    if (!item) {
      return { ...row, backupItemIds, backups, itemMissing: true };
    }

    return {
      ...row,
      ...itemValues(item),
      id: row.id,
      itemId,
      servingsUsed: row.servingsUsed,
      notes: row.notes,
      backupItemIds,
      backups,
      itemMissing: false,
    };
  });
}

/**
 * Copy an item's current fields into the meal rows that link to it.
 *
 * Used just before the item is deleted: a linked row's stored fields are only
 * the copy from the meal's last save, while the meal showed the item's
 * current values. Writing those in keeps the meal's totals unchanged once the
 * row reads itemMissing. servingsUsed, notes and the links stay the row's own.
 *
 * @param {Array} ingredients - Stored meal ingredient rows
 * @param {object} item - The item record about to be deleted
 * @param {string} itemId - The item's id
 * @returns {Array | null} New rows, or null when no row links to the item
 */
export function snapshotItemInRows(ingredients, item, itemId) {
  if (!Array.isArray(ingredients) || !isObject(item) || typeof itemId !== 'string' || !itemId) return null;

  let changed = false;
  const rows = ingredients.map((row) => {
    if (!isObject(row) || row.itemId !== itemId) return row;
    changed = true;
    return { ...row, ...itemValues(item) };
  });
  return changed ? rows : null;
}

/**
 * List the meals that use an item, as primary or backup.
 *
 * A meal appears once; 'primary' wins over 'backup'. Rows saved by older
 * versions (no itemId, no backupItemIds array) are skipped.
 *
 * @param {Array} meals - Meals with id, name and ingredients
 * @param {string} itemId - The item's id
 * @returns {Array<{id: string, name: string, role: 'primary' | 'backup'}>}
 */
export function mealsUsingItem(meals, itemId) {
  if (!Array.isArray(meals) || typeof itemId !== 'string' || !itemId) return [];

  const result = [];
  for (const meal of meals) {
    if (!isObject(meal) || !Array.isArray(meal.ingredients)) continue;

    let role = null;
    for (const row of meal.ingredients) {
      if (!isObject(row)) continue;
      if (row.itemId === itemId) {
        role = 'primary';
        break;
      }
      if (Array.isArray(row.backupItemIds) && row.backupItemIds.includes(itemId)) role = 'backup';
    }

    if (role) result.push({ id: meal.id, name: meal.name, role });
  }
  return result;
}
