/**
 * Export helpers.
 *
 * Data a user typed in should be retrievable without a database client.
 */

import { calculateIngredientTotals } from './mealCalc.js';
import { ML_PER_CUP } from './units.js';

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // A cell starting with =, +, -, @, tab or CR would run as a formula in a
  // spreadsheet, so a leading ' makes it text. Plain numbers stay numbers.
  if (/^[=+\-@\t\r]/.test(text) && !/^[+-]?\d+(\.\d+)?$/.test(text)) {
    text = `'${text}`;
  }
  // A cell containing a comma, a quote or a newline must be quoted, and
  // inner quotes must be doubled.
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** The row's item id, or '' when it is missing or not a string. */
function itemIdCell(ingredient) {
  return typeof ingredient.itemId === 'string' ? ingredient.itemId : '';
}

/** The row's backup item ids joined with ';' in order, or '' when it has none. */
function backupItemIdsCell(ingredient) {
  if (!Array.isArray(ingredient.backupItemIds)) return '';
  return ingredient.backupItemIds.filter((id) => typeof id === 'string').join(';');
}

/**
 * Build a CSV of every ingredient across the given meals.
 *
 * @param {Array} meals - Meals to export
 * @returns {string} CSV text with a header row
 */
export function mealsToCsv(meals) {
  const header = [
    'Meal', 'Servings Per Meal', 'Ingredient', 'Item ID', 'Backup Item IDs', 'Serving Size', 'Serving Unit',
    'Servings Used', 'Calories', 'Protein (g)', 'Carbs (g)', 'Fat (g)',
    'Price', 'Store URL', 'Store', 'Notes',
  ];

  const rows = [header];

  for (const meal of meals) {
    const ingredients = Array.isArray(meal.ingredients) ? meal.ingredients : [];
    if (ingredients.length === 0) {
      rows.push([meal.name, meal.servingsPerMeal, '(no ingredients)', '', '', '', '', '', '', '', '', '', '', '', '', meal.notes || '']);
      continue;
    }
    for (const ingredient of ingredients) {
      const totals = calculateIngredientTotals(ingredient);
      rows.push([
        meal.name,
        meal.servingsPerMeal,
        ingredient.name || '',
        itemIdCell(ingredient),
        backupItemIdsCell(ingredient),
        ingredient.servingSizeQuantity ?? '',
        ingredient.servingSizeUnit || '',
        ingredient.servingsUsed ?? '',
        totals.calories.toFixed(1),
        totals.protein.toFixed(1),
        totals.carbs.toFixed(1),
        totals.fat.toFixed(1),
        ingredient.price ?? '',
        ingredient.productUrl || '',
        ingredient.store || '',
        ingredient.notes || '',
      ]);
    }
  }

  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

/** Grams in 1 cup for a stored density, to 1 decimal, or '' when there is none. */
function cupWeightCell(density) {
  if (density === null || density === undefined || density === '') return '';
  const value = Number(density);
  if (!Number.isFinite(value) || value <= 0) return '';
  return Math.round(value * ML_PER_CUP * 10) / 10;
}

/**
 * Build a CSV with one row per pantry item.
 *
 * @param {Array} items - Pantry items to export (a non-array is treated as empty)
 * @returns {string} CSV text with a header row
 */
export function pantryToCsv(items) {
  const header = [
    'ID', 'Name', 'Brand', 'Barcode', 'Package size', 'Serving Size', 'Serving Unit',
    'Servings Per Container', 'Calories', 'Protein (g)', 'Carbs (g)', 'Fat (g)',
    'Price', 'Cup Weight (g)', 'Store URL', 'Store', 'Notes',
  ];

  const rows = [header];

  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item !== 'object') continue;
    rows.push([
      item.id,
      item.name,
      item.brand,
      item.barcode,
      item.packageSize,
      item.servingSizeQuantity,
      item.servingSizeUnit,
      item.servingsPerContainer,
      item.caloriesPerServing,
      item.proteinPerServing,
      item.carbsPerServing,
      item.fatPerServing,
      item.price,
      cupWeightCell(item.density),
      item.productUrl,
      item.store,
      item.notes,
    ].map((value) => (typeof value === 'number' && !Number.isFinite(value) ? '' : value)));
  }

  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

/**
 * Serialize meals and pantry items as readable JSON.
 *
 * @param {Array} meals - Meals to export
 * @param {Array} [pantry] - Pantry items to export (a non-array is treated as empty)
 * @returns {string} JSON text
 */
export function mealsToJson(meals, pantry = []) {
  const items = Array.isArray(pantry) ? pantry : [];
  const cleanItems = items.map(({ userId, ...item }) => item);
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      mealCount: meals.length,
      meals: meals.map(({ userId, ...meal }) => ({
        ...meal,
        ...(Array.isArray(meal.ingredients) && {
          // backups and itemMissing are response-only: itemId and backupItemIds are what is stored.
          ingredients: meal.ingredients.map((row) => {
            if (!row || typeof row !== 'object') return row;
            const { backups, itemMissing, ...stored } = row;
            return stored;
          }),
        }),
      })),
      itemCount: items.length,
      items: cleanItems,
      // Kept, with the same content as items, for readers of older exports.
      pantryCount: items.length,
      pantry: cleanItems,
    },
    null,
    2
  );
}

/**
 * Trigger a browser download of text content.
 *
 * @param {string} filename - Suggested file name
 * @param {string} content - File body
 * @param {string} mimeType - Content type
 */
export function downloadText(filename, content, mimeType) {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Release on the next tick, so the click has been handled.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Build a dated file name.
 *
 * @param {string} base - Name without an extension
 * @param {string} extension - File extension without a dot
 * @returns {string} File name such as "meals-2026-09-17.csv"
 */
export function datedFilename(base, extension) {
  const date = new Date().toISOString().slice(0, 10);
  return `${base}-${date}.${extension}`;
}
