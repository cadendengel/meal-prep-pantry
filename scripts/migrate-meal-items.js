// Links meal ingredient rows saved before items existed to the user's items.
//
//   node scripts/migrate-meal-items.js [--apply] [--user {userId}]
//
// Without --apply it prints what it would change and writes nothing. With
// --apply it inserts the planned items and sets itemId on the matched rows.
// It never deletes a document or a field. A person runs it; the app never does.

import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { ObjectId } from 'mongodb';
import { planMigration } from '../lib/migrateMealItems.js';

const COUNTS = [
  ['mealsScanned', 'meals scanned'],
  ['rowsScanned', 'rows scanned'],
  ['alreadyLinked', 'rows already linked'],
  ['linkedBySource', 'rows linked by source item'],
  ['linkedByBarcode', 'rows linked by barcode'],
  ['linkedByName', 'rows linked by name'],
  ['newItems', 'new items'],
];

function emptyTotals() {
  return Object.fromEntries([...COUNTS.map(([key]) => [key, 0]), ['skipped', 0], ['differences', 0]]);
}

function quote(value) {
  return JSON.stringify(value ?? null);
}

/**
 * The host part of a MongoDB connection string, without the scheme,
 * credentials, database or options, so it can be printed safely.
 *
 * @param {string} uri - Connection string
 * @returns {string} Host list, or 'unknown host'
 */
export function hostOf(uri) {
  if (typeof uri !== 'string') return 'unknown host';
  let rest = uri.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const at = rest.lastIndexOf('@');
  if (at >= 0) rest = rest.slice(at + 1);
  rest = rest.split(/[/?]/)[0];
  return rest || 'unknown host';
}

/**
 * Parse the command line.
 *
 * @param {string[]} args - process.argv.slice(2)
 * @returns {{ apply: boolean, userId?: string }}
 */
export function parseArgs(args) {
  const options = { apply: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--apply') {
      options.apply = true;
    } else if (arg === '--user') {
      const value = args[index + 1];
      if (typeof value !== 'string' || value.trim() === '' || value.startsWith('--')) {
        throw new Error('--user needs a user id');
      }
      options.userId = value.trim();
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}. Usage: node scripts/migrate-meal-items.js [--apply] [--user {userId}]`);
    }
  }
  return options;
}

function logUserReport(log, userId, report) {
  log('');
  log(`User ${userId}:`);
  for (const [key, label] of COUNTS) log(`  ${label}: ${report[key]}`);
  log(`  rows skipped: ${report.skipped.length}`);

  for (const link of report.links) {
    const verb = link.rule === 'new' ? 'new item' : `by ${link.rule}`;
    log(`  link (${verb}): meal ${quote(link.mealName)} (${link.mealId}) row ${quote(link.rowName)} (${link.rowId}) -> item ${quote(link.itemName)} (${link.itemId})`);
  }
  for (const skip of report.skipped) {
    log(`  skipped (${skip.reason}): meal ${quote(skip.mealName)} (${skip.mealId}) row ${quote(skip.rowName)} (${skip.rowId})`);
  }
  for (const diff of report.differences) {
    log(`  differs (${diff.fields.join(', ')}): meal ${quote(diff.mealName)} row ${quote(diff.rowName)} item ${quote(diff.itemName)} (${diff.itemId})`);
  }
}

/**
 * Plan, report and, with apply, write the links for each user.
 *
 * @param {object} options
 * @param {object} options.db - A MongoDB Db (or a fake with the same calls)
 * @param {boolean} [options.apply] - Write the plan; without it nothing is written
 * @param {string} [options.userId] - Only this user; otherwise every user with meals
 * @param {Function} [options.log] - Where lines are printed
 * @param {string} [options.host] - Database host to print
 * @returns {Promise<{ users: Array, totals: object }>}
 */
export async function run({ db, apply = false, userId, log = console.log, host } = {}) {
  log(`Database: ${db.databaseName} on ${host ?? 'unknown host'}`);
  log(apply ? 'Mode: --apply (writes the changes below)' : 'Mode: dry run (writes nothing; add --apply to write)');

  const mealsCollection = db.collection('meals');
  const itemsCollection = db.collection('ingredients');

  const userIds = userId !== undefined
    ? [userId]
    : (await mealsCollection.distinct('userId')).filter((id) => typeof id === 'string' && id !== '');

  const totals = emptyTotals();
  const users = [];

  for (const user of userIds) {
    const storedMeals = await mealsCollection.find({ userId: user }).toArray();
    const storedItems = await itemsCollection.find({ userId: user }).toArray();

    const mealIds = new Map();
    const meals = storedMeals.map((meal) => {
      const id = String(meal._id);
      mealIds.set(id, meal._id);
      return { id, name: meal.name, ingredients: meal.ingredients };
    });
    const items = storedItems.map(({ _id, ...item }) => ({ ...item, id: String(_id) }));

    const { newItems, mealUpdates, report } = planMigration(meals, items);
    logUserReport(log, user, report);

    for (const [key] of COUNTS) totals[key] += report[key];
    totals.skipped += report.skipped.length;
    totals.differences += report.differences.length;

    if (apply) {
      // Items first: a crash between the two leaves an unused item rather
      // than a row pointing at an item that does not exist.
      for (const { id, ...fields } of newItems) {
        const now = new Date().toISOString();
        await itemsCollection.insertOne({ _id: new ObjectId(id), userId: user, ...fields, createdAt: now, updatedAt: now });
      }
      // Only ingredients is set: updatedAt stays, so the meal list keeps its order.
      for (const update of mealUpdates) {
        await mealsCollection.updateOne(
          { _id: mealIds.get(update.mealId), userId: user },
          { $set: { ingredients: update.ingredients } },
        );
      }
    }

    users.push({ userId: user, newItems, mealUpdates, report });
  }

  log('');
  log(`Total over ${userIds.length} user(s):`);
  for (const [key, label] of COUNTS) log(`  ${label}: ${totals[key]}`);
  log(`  rows skipped: ${totals.skipped}`);
  log(`  rows that differ from their item: ${totals.differences}`);
  log(apply ? 'Applied.' : 'Dry run: nothing was written.');

  return { users, totals };
}

async function main() {
  let client;
  try {
    const options = parseArgs(process.argv.slice(2));
    // Imported here: lib/mongodb.js throws at import without MONGODB_URI,
    // and the tests import run() with no database.
    const mongodb = await import('../lib/mongodb.js');
    client = await mongodb.default;
    const db = await mongodb.getDatabase();
    await run({ db, ...options, host: hostOf(process.env.MONGODB_URI) });
  } catch (error) {
    console.error(`migrate-meal-items failed: ${error?.message ?? error}`);
    process.exitCode = 1;
  } finally {
    if (client) await client.close().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
