import { getStoreFromUrl } from './nutritionParser.js';
import { ingredientCost } from './mealCalc.js';
import { isSafeHttpUrl } from '../../lib/urlSafety.js';
import { sumQuantities, formatQuantity, isValidDensity } from './units.js';

export const UNGROUPED = 'Other / no link';

function hasItemId(ingredient) {
  return typeof ingredient.itemId === 'string' && ingredient.itemId !== '';
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Push one row's amount: serving size times servings, else bare servings. */
function pushQuantity(quantities, servings, sizeQty, unit) {
  if (servings > 0 && sizeQty > 0 && unit) {
    quantities.push({ quantity: sizeQty * servings, unit });
  } else if (servings > 0) {
    quantities.push({ quantity: servings, unit: 'serving' });
  }
}

/** A line bought as its rows' own (primary) items. */
function primaryLine(entry) {
  const first = entry.rows[0];
  const line = {
    name: entry.primaryName,
    store: getStoreFromUrl(first.productUrl) || UNGROUPED,
    productUrl: isSafeHttpUrl(first.productUrl) ? first.productUrl : null,
    quantities: [],
    density: null,
    cost: 0,
    swappedFrom: null,
    swappedTo: null,
  };
  for (const ingredient of entry.rows) {
    if (line.density === null && isValidDensity(ingredient.density)) {
      line.density = ingredient.density;
    }
    pushQuantity(
      line.quantities,
      Number(ingredient.servingsUsed) || 0,
      Number(ingredient.servingSizeQuantity) || 0,
      ingredient.servingSizeUnit,
    );
    line.cost += ingredientCost(ingredient);
  }
  return line;
}

/**
 * Combine the ingredients of the chosen meals into one list per store.
 *
 * Rows linked to an item (itemId) combine by that item; rows saved before
 * items existed combine by their lowercased, trimmed name. A linked and an
 * unlinked row of the same name stay separate lines.
 *
 * Quantities of the same line add up, converting between units of
 * one dimension. Mass and volume combine into one total only when one of
 * that line's entries carries a density (the first valid one found
 * wins); without one they stay separate.
 *
 * Each line carries `backups`: the union of its rows' backups, in order of
 * first appearance, without repeats.
 */
export function buildList(meals, selectedIds) {
  const chosen = meals.filter((m) => selectedIds.has(m.id));
  const byKey = new Map();

  for (const meal of chosen) {
    for (const ingredient of meal.ingredients || []) {
      if (!isObject(ingredient)) continue;
      const name = (ingredient.name || '').trim();
      if (!name) continue;

      const key = hasItemId(ingredient) ? `item:${ingredient.itemId}` : `name:${name.toLowerCase()}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          key, primaryName: name, rows: [], backups: [], backupIds: new Set(), meals: new Set(),
        });
      }

      const entry = byKey.get(key);
      entry.rows.push(ingredient);
      entry.meals.add(meal.name);
      for (const backup of Array.isArray(ingredient.backups) ? ingredient.backups : []) {
        if (!isObject(backup) || typeof backup.id !== 'string' || backup.id === '') continue;
        if (entry.backupIds.has(backup.id)) continue;
        entry.backupIds.add(backup.id);
        entry.backups.push(backup);
      }
    }
  }

  const lines = Array.from(byKey.values()).map((entry) => ({
    key: entry.key,
    primaryName: entry.primaryName,
    backups: entry.backups,
    meals: entry.meals,
    ...primaryLine(entry),
  }));

  const byStore = new Map();
  for (const entry of lines) {
    const totals = sumQuantities(entry.quantities, { density: entry.density });
    const row = {
      ...entry,
      meals: Array.from(entry.meals),
      totals: totals.map((t) => formatQuantity(t.quantity, t.unit)).join(' + '),
      convertedWithDensity: totals.some((t) => t.convertedWithDensity === true),
    };
    if (!byStore.has(entry.store)) byStore.set(entry.store, []);
    byStore.get(entry.store).push(row);
  }

  // Named stores first, alphabetically. The unlinked bucket goes last.
  return Array.from(byStore.entries())
    .sort((a, b) => {
      if (a[0] === UNGROUPED) return 1;
      if (b[0] === UNGROUPED) return -1;
      return a[0].localeCompare(b[0]);
    })
    .map(([store, rows]) => ({
      store,
      rows: rows.sort((a, b) => a.name.localeCompare(b.name)),
      cost: rows.reduce((sum, r) => sum + r.cost, 0),
    }));
}
