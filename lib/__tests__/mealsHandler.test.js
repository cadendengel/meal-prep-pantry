import { describe, it, expect, beforeEach, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { fakeReq, fakeRes, fakeCollection } from './handlerFakes.js';

// The meals handlers with fake users, meals and ingredients collections, so
// the resolved rows and the item query's filter can be checked.
const db = vi.hoisted(() => ({ users: [], meals: null, ingredients: null }));

vi.mock('../mongodb.js', () => ({
  getUsersCollection: async () => ({
    async findOne(filter) {
      return db.users.find((user) => user._id.toString() === filter._id.toString()) ?? null;
    },
  }),
  getMealsCollection: async () => db.meals,
  getIngredientsCollection: async () => db.ingredients,
}));

// lib/auth.js throws at import without JWT_SECRET.
process.env.JWT_SECRET = 'test-secret';
const { default: mealsHandler } = await import('../../api/meals/index.js');
const { default: mealHandler } = await import('../../api/meal.js');

const ITEM_ID = new ObjectId();
const BACKUP_ID = new ObjectId();
const OTHER_ITEM_ID = new ObjectId();
const MEAL_ID = new ObjectId();
const OLD_MEAL_ID = new ObjectId();

let userId;
let otherUserId;
let token;

const oldRow = {
  id: 'old-1', sourceIngredientId: ITEM_ID.toString(), name: 'Oats', caloriesPerServing: 120,
  proteinPerServing: 5, carbsPerServing: 20, fatPerServing: 2, servingsUsed: 1.5,
  servingSizeQuantity: 40, servingSizeUnit: 'g', price: 3, servingsPerContainer: 10, notes: '',
};

beforeEach(() => {
  const me = new ObjectId();
  const other = new ObjectId();
  userId = me.toString();
  otherUserId = other.toString();
  db.users = [{ _id: me, name: 'Cook' }, { _id: other, name: 'Other' }];
  token = jwt.sign({ userId }, 'test-secret', { expiresIn: '1h' });

  db.ingredients = fakeCollection([
    { _id: ITEM_ID, userId, name: 'Rice', caloriesPerServing: 150, notes: 'item note' },
    { _id: BACKUP_ID, userId, name: 'Rice B', caloriesPerServing: 140 },
    { _id: OTHER_ITEM_ID, userId: otherUserId, name: 'Not yours', caloriesPerServing: 999 },
  ]);
  db.meals = fakeCollection([
    {
      _id: MEAL_ID,
      userId,
      name: 'Bowl',
      servingsPerMeal: 1,
      ingredients: [
        {
          id: 'r1', itemId: ITEM_ID.toString(), backupItemIds: [BACKUP_ID.toString()], name: 'Rice',
          caloriesPerServing: 100, servingsUsed: 2, notes: 'meal note',
        },
        { id: 'r2', itemId: OTHER_ITEM_ID.toString(), name: 'Saved copy', caloriesPerServing: 50, servingsUsed: 1, notes: '' },
      ],
    },
    { _id: OLD_MEAL_ID, userId, name: 'Old', servingsPerMeal: 1, ingredients: [oldRow] },
  ]);
});

function itemQueries() {
  return db.ingredients.calls.filter((call) => call.op === 'find');
}

async function call(handler, options) {
  const res = fakeRes();
  await handler(fakeReq({ token, ...options }), res);
  return res;
}

function expectResolvedBowl(meal) {
  const [linked, foreign] = meal.ingredients;
  expect(linked).toMatchObject({
    id: 'r1', name: 'Rice', caloriesPerServing: 150, servingsUsed: 2, notes: 'meal note', itemMissing: false,
  });
  expect(linked.backups).toEqual([{ id: BACKUP_ID.toString(), name: 'Rice B', caloriesPerServing: 140 }]);
  // Another user's item is never read, so the row keeps its saved copy.
  expect(foreign).toMatchObject({ name: 'Saved copy', caloriesPerServing: 50, itemMissing: true });
}

describe('GET /api/meals', () => {
  it('returns rows resolved from the user\'s items and filters the item query by userId', async () => {
    const res = await call(mealsHandler, { method: 'GET' });
    expect(res.code).toBe(200);
    const meals = res.body.meals;
    expectResolvedBowl(meals.find((meal) => meal.id === MEAL_ID.toString()));
    expect(itemQueries()).toEqual([{ op: 'find', filter: { userId } }]);
  });

  it('returns a meal saved before item links unchanged, with backups []', async () => {
    const res = await call(mealsHandler, { method: 'GET' });
    const old = res.body.meals.find((meal) => meal.id === OLD_MEAL_ID.toString());
    expect(old.ingredients).toEqual([{ ...oldRow, backups: [] }]);
  });

  it('works when the user has no items', async () => {
    db.ingredients = fakeCollection([]);
    const res = await call(mealsHandler, { method: 'GET' });
    expect(res.code).toBe(200);
    const bowl = res.body.meals.find((meal) => meal.id === MEAL_ID.toString());
    expect(bowl.ingredients[0]).toMatchObject({ caloriesPerServing: 100, itemMissing: true, backups: [] });
  });

  it('does not read items for an unauthenticated request', async () => {
    const res = await call(mealsHandler, { method: 'GET', token: null });
    expect(res.code).toBe(401);
    expect(itemQueries()).toEqual([]);
  });
});

describe('POST /api/meals', () => {
  it('returns the created meal resolved, and stores no response-only keys', async () => {
    const res = await call(mealsHandler, {
      method: 'POST',
      body: {
        name: 'New',
        servingsPerMeal: 1,
        ingredients: [{
          id: 'n1', itemId: ITEM_ID.toString(), name: 'Old name', caloriesPerServing: 1, servingsUsed: 3,
          backups: [{}], itemMissing: true,
        }],
      },
    });
    expect(res.code).toBe(201);
    expect(res.body.meal.ingredients[0]).toMatchObject({
      id: 'n1', name: 'Rice', caloriesPerServing: 150, servingsUsed: 3, itemMissing: false, backups: [],
    });
    const stored = db.meals.docs.at(-1).ingredients[0];
    expect(stored).toMatchObject({ itemId: ITEM_ID.toString(), name: 'Old name', caloriesPerServing: 1 });
    expect(stored).not.toHaveProperty('backups');
    expect(stored).not.toHaveProperty('itemMissing');
    expect(itemQueries()).toEqual([{ op: 'find', filter: { userId } }]);
  });

  it('does not read items when the payload is invalid', async () => {
    const res = await call(mealsHandler, {
      method: 'POST',
      body: { name: 'New', servingsPerMeal: 1, ingredients: [{ name: 'x', itemId: 'abc' }] },
    });
    expect(res.code).toBe(400);
    expect(res.body.error).toBe('Invalid itemId for ingredient 1');
    expect(itemQueries()).toEqual([]);
  });
});

describe('GET /api/meals/:id', () => {
  it('returns the meal with resolved rows and filters the item query by userId', async () => {
    const res = await call(mealHandler, { method: 'GET', query: { id: MEAL_ID.toString() } });
    expect(res.code).toBe(200);
    expectResolvedBowl(res.body.meal);
    expect(itemQueries()).toEqual([{ op: 'find', filter: { userId } }]);
  });

  it('returns a meal saved before item links with the same fields', async () => {
    const res = await call(mealHandler, { method: 'GET', query: { id: OLD_MEAL_ID.toString() } });
    expect(res.code).toBe(200);
    expect(res.body.meal.ingredients).toEqual([{ ...oldRow, backups: [] }]);
  });

  it('answers 404 for another user\'s meal without reading items', async () => {
    token = jwt.sign({ userId: otherUserId }, 'test-secret', { expiresIn: '1h' });
    const res = await call(mealHandler, { method: 'GET', query: { id: MEAL_ID.toString() } });
    expect(res.code).toBe(404);
    expect(itemQueries()).toEqual([]);
  });
});

describe('PUT /api/meals/:id', () => {
  it('returns the updated meal resolved', async () => {
    const res = await call(mealHandler, {
      method: 'PUT',
      query: { id: MEAL_ID.toString() },
      body: {
        name: 'Bowl',
        servingsPerMeal: 1,
        ingredients: [{ id: 'r1', itemId: ITEM_ID.toString(), backupItemIds: [BACKUP_ID.toString()], servingsUsed: 4 }],
      },
    });
    expect(res.code).toBe(200);
    expect(res.body.meal.ingredients[0]).toMatchObject({
      id: 'r1', name: 'Rice', caloriesPerServing: 150, servingsUsed: 4, itemMissing: false,
    });
    expect(res.body.meal.ingredients[0].backups.map((b) => b.id)).toEqual([BACKUP_ID.toString()]);
    expect(itemQueries()).toEqual([{ op: 'find', filter: { userId } }]);
  });

  it('does not read items when the meal is not found', async () => {
    const res = await call(mealHandler, {
      method: 'PUT',
      query: { id: new ObjectId().toString() },
      body: { name: 'Bowl', servingsPerMeal: 1, ingredients: [] },
    });
    expect(res.code).toBe(404);
    expect(itemQueries()).toEqual([]);
  });
});
