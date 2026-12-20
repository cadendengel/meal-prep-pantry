// Plans the one-time link of old meal ingredient rows to the user's items.
// Pure: it reads the meals and items it is given and writes nothing. The
// script in scripts/migrate-meal-items.js loads the data and applies the plan.

import { ObjectId } from 'mongodb';
import { buildIngredientFields } from './validation.js';

// The fields whose difference between a row's copy and its item the report lists.
export const COMPARED_FIELDS = [
  'caloriesPerServing',
  'proteinPerServing',
  'carbsPerServing',
  'fatPerServing',
  'servingSizeQuantity',
  'servingSizeUnit',
  'price',
];

const EDGE_WHITESPACE = /^[\s\p{White_Space}]+|[\s\p{White_Space}]+$/gu;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value !== '';
}

// Trimmed, including Unicode whitespace that String#trim keeps (U+0085).
// A value that is not a string counts as ''.
function trimText(value) {
  return typeof value === 'string' ? value.replace(EDGE_WHITESPACE, '') : '';
}

function matchKey(value) {
  return trimText(value).toLowerCase();
}

// Compare by code point, the order MongoDB sorts strings in.
function compareCodePoints(a, b) {
  const left = [...(typeof a === 'string' ? a : '')];
  const right = [...(typeof b === 'string' ? b : '')];
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const diff = left[index].codePointAt(0) - right[index].codePointAt(0);
    if (diff !== 0) return diff;
  }
  return left.length - right.length;
}

// The first candidate by name; ties keep pool order (sort is stable).
function firstByName(candidates) {
  if (candidates.length === 0) return null;
  return [...candidates].sort((a, b) => compareCodePoints(a.name, b.name))[0];
}

// Blank, null and undefined are null; a numeric string is its number, so
// '150' and 150 agree. Anything else compares as a string.
function comparableNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && trimText(value) === '') return null;
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : String(value);
}

function comparableValue(field, value) {
  if (field === 'servingSizeUnit') return typeof value === 'string' ? value : '';
  return comparableNumber(value);
}

function differingFields(row, item) {
  return COMPARED_FIELDS.filter(
    (field) => comparableValue(field, row[field]) !== comparableValue(field, item[field]),
  );
}

function defaultNewId() {
  return new ObjectId().toHexString();
}

/**
 * Plan the links from one user's unlinked meal rows to their items.
 *
 * For each row without an itemId, in order: (a) sourceIngredientId naming an
 * existing item; (b) the same trimmed barcode; (c) the same name, case
 * ignored, and the same brand, or, for a row with no brand, the only item
 * with that name; (d) otherwise a new item built from the row. Planned items
 * join the pool, so rows of one new product share one new item.
 *
 * @param {Array} meals - The user's meals, each { id, name, ingredients }
 * @param {Array} items - The user's items, each with id as the _id string
 * @param {{ newId?: () => string }} [options] - newId makes a new item's id
 *   (a 24-hex ObjectId string, as lib/validation.js requires of itemId)
 * @returns {{ newItems: Array, mealUpdates: Array, report: object }}
 */
export function planMigration(meals, items, { newId = defaultNewId } = {}) {
  const existing = Array.isArray(items)
    ? items.filter((item) => isObject(item) && isNonEmptyString(item.id))
    : [];
  const existingById = new Map(existing.map((item) => [item.id, item]));
  const pool = [...existing];

  const newItems = [];
  const mealUpdates = [];
  const report = {
    mealsScanned: 0,
    rowsScanned: 0,
    alreadyLinked: 0,
    linkedBySource: 0,
    linkedByBarcode: 0,
    linkedByName: 0,
    newItems: 0,
    skipped: [],
    links: [],
    differences: [],
  };

  function findByBarcode(row) {
    const barcode = trimText(row.barcode);
    if (!barcode) return null;
    return firstByName(pool.filter((item) => trimText(item.barcode) === barcode));
  }

  function findByName(row) {
    const name = matchKey(row.name);
    const brand = matchKey(row.brand);
    const sameName = pool.filter((item) => matchKey(item.name) === name);
    const sameBrand = firstByName(sameName.filter((item) => matchKey(item.brand) === brand));
    if (sameBrand) return sameBrand;
    if (brand === '' && sameName.length === 1) return sameName[0];
    return null;
  }

  function planNewItem(row) {
    const { updatedAt, ...fields } = buildIngredientFields({ ...row, brand: '', notes: '' });
    const item = { id: newId(), ...fields };
    newItems.push(item);
    pool.push(item);
    return item;
  }

  for (const meal of Array.isArray(meals) ? meals : []) {
    if (!isObject(meal)) continue;
    report.mealsScanned += 1;
    if (!Array.isArray(meal.ingredients)) continue;

    const mealName = meal.name;
    let changed = false;

    const ingredients = meal.ingredients.map((row) => {
      report.rowsScanned += 1;

      if (!isObject(row)) {
        report.skipped.push({ mealId: meal.id, mealName, rowId: null, rowName: null, reason: 'not an object' });
        return row;
      }

      if (isNonEmptyString(row.itemId)) {
        report.alreadyLinked += 1;
        return row;
      }

      if (trimText(row.name) === '') {
        report.skipped.push({
          mealId: meal.id, mealName, rowId: row.id ?? null, rowName: row.name ?? null, reason: 'blank name',
        });
        return row;
      }

      let rule;
      let item = isNonEmptyString(row.sourceIngredientId) ? existingById.get(row.sourceIngredientId) : undefined;
      if (item) {
        rule = 'source';
        report.linkedBySource += 1;
      } else if ((item = findByBarcode(row))) {
        rule = 'barcode';
        report.linkedByBarcode += 1;
      } else if ((item = findByName(row))) {
        rule = 'name';
        report.linkedByName += 1;
      } else {
        item = planNewItem(row);
        rule = 'new';
        report.newItems += 1;
      }

      report.links.push({
        mealId: meal.id, mealName, rowId: row.id ?? null, rowName: row.name, itemId: item.id, itemName: item.name, rule,
      });

      const fields = differingFields(row, item);
      if (fields.length > 0) {
        report.differences.push({
          mealId: meal.id, mealName, rowName: row.name, itemName: item.name, itemId: item.id, fields,
        });
      }

      changed = true;
      return { ...row, itemId: item.id };
    });

    if (changed) mealUpdates.push({ mealId: meal.id, mealName, ingredients });
  }

  return { newItems, mealUpdates, report };
}
