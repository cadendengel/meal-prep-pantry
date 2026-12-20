import { getStoreFromUrl } from './nutritionParser.js';
import { ingredientCost } from './mealCalc.js';
import { isSafeHttpUrl } from '../../lib/urlSafety.js';
import { sumQuantities, formatQuantity, isValidDensity } from './units.js';

export const UNGROUPED = 'Other / no link';

/**
 * Combine the ingredients of the chosen meals into one list per store.
 *
 * Quantities of the same ingredient add up, converting between units of
 * one dimension. Mass and volume combine into one total only when one of
 * that ingredient's entries carries a density (the first valid one found
 * wins); without one they stay separate.
 */
export function buildList(meals, selectedIds) {
  const chosen = meals.filter((m) => selectedIds.has(m.id));
  const byKey = new Map();

  for (const meal of chosen) {
    for (const ingredient of meal.ingredients || []) {
      const name = (ingredient.name || '').trim();
      if (!name) continue;

      const key = name.toLowerCase();
      if (!byKey.has(key)) {
        byKey.set(key, {
          name,
          store: getStoreFromUrl(ingredient.productUrl) || UNGROUPED,
          productUrl: isSafeHttpUrl(ingredient.productUrl) ? ingredient.productUrl : null,
          quantities: [],
          density: null,
          cost: 0,
          meals: new Set(),
        });
      }

      const entry = byKey.get(key);
      entry.meals.add(meal.name);
      if (entry.density === null && isValidDensity(ingredient.density)) {
        entry.density = ingredient.density;
      }

      const servings = Number(ingredient.servingsUsed) || 0;
      const sizeQty = Number(ingredient.servingSizeQuantity) || 0;
      if (servings > 0 && sizeQty > 0 && ingredient.servingSizeUnit) {
        entry.quantities.push({ quantity: sizeQty * servings, unit: ingredient.servingSizeUnit });
      } else if (servings > 0) {
        entry.quantities.push({ quantity: servings, unit: 'serving' });
      }

      entry.cost += ingredientCost(ingredient);
    }
  }

  const byStore = new Map();
  for (const entry of byKey.values()) {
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
