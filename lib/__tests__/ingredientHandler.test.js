import { describe, it, expect, beforeEach, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { fakeReq, fakeRes, fakeCollection } from './handlerFakes.js';
import { resolveMealIngredients } from '../mealItems.js';
import { mealTotals } from '../../src/utils/mealCalc.js';

// DELETE /api/ingredients/:id with fake collections: a meal row linked to the
// item keeps the item's last values, so the meal's totals do not change.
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

process.env.JWT_SECRET = 'test-secret';
const { default: ingredientHandler } = await import('../../api/ingredient.js');

const ITEM_ID = new ObjectId();
const OTHER_ITEM_ID = new ObjectId();
const MEAL_ID = new ObjectId();
const OTHER_USER_MEAL_ID = new ObjectId();

let userId;
let token;

// The row as the meal's last save stored it: 100 calories.
const savedRow = {
  id: 'r1', itemId: ITEM_ID.toString(), sourceIngredientId: ITEM_ID.toString(), name: 'Granola',
  caloriesPerServing: 100, proteinPerServing: 2, carbsPerServing: 10, fatPerServing: 1,
  servingSizeQuantity: 40, servingSizeUnit: 'g', servingsPerContainer: 10, price: 4,
  servingsUsed: 2, notes: 'meal note', productUrl: '', barcode: '', density: null,
};
const otherRow = { ...savedRow, id: 'r2', itemId: OTHER_ITEM_ID.toString(), name: 'Milk', caloriesPerServing: 50 };

function del(id = ITEM_ID.toString()) {
  const res = fakeRes();
  return ingredientHandler(fakeReq({ method: 'DELETE', token, query: { id } }), res).then(() => res);
}

beforeEach(() => {
  const me = new ObjectId();
  const other = new ObjectId();
  userId = me.toString();
  db.users = [{ _id: me, name: 'Cook' }];
  token = jwt.sign({ userId }, 'test-secret', { expiresIn: '1h' });

  // Granola edited to 250 calories after the meal was saved; the item also
  // holds an old unknown unit.
  db.ingredients = fakeCollection([
    { _id: ITEM_ID, userId, name: 'Granola', caloriesPerServing: 250, proteinPerServing: 6, carbsPerServing: 30,
      fatPerServing: 9, servingSizeQuantity: 50, servingSizeUnit: 'cups', servingsPerContainer: 8, price: 5,
      notes: 'item note' },
    { _id: OTHER_ITEM_ID, userId, name: 'Milk', caloriesPerServing: 50 },
  ]);
  db.meals = fakeCollection([
    { _id: MEAL_ID, userId, name: 'Bowl', servingsPerMeal: 1, ingredients: [savedRow, otherRow] },
    { _id: OTHER_USER_MEAL_ID, userId: other.toString(), name: 'Theirs', servingsPerMeal: 1, ingredients: [savedRow] },
  ]);
});

describe('DELETE /api/ingredients/:id', () => {
  it('keeps the meal totals the user saw just before the delete', async () => {
    const meal = () => db.meals.docs.find((doc) => doc._id.equals(MEAL_ID));
    const items = () => db.ingredients.docs.map(({ _id, ...rest }) => ({ ...rest, id: _id.toString() }));
    const before = mealTotals(resolveMealIngredients(meal().ingredients, items()));

    const res = await del();
    expect(res.code).toBe(200);
    expect(db.ingredients.docs.some((doc) => doc._id.equals(ITEM_ID))).toBe(false);

    const after = resolveMealIngredients(meal().ingredients, items());
    expect(after[0].itemMissing).toBe(true);
    expect(mealTotals(after)).toEqual(before);
    expect(before.calories).toBe(600);
  });

  it('writes the item values but keeps the row\'s own amount, notes and links', async () => {
    await del();
    const [row, untouched] = db.meals.docs.find((doc) => doc._id.equals(MEAL_ID)).ingredients;
    expect(row).toMatchObject({
      id: 'r1', itemId: ITEM_ID.toString(), sourceIngredientId: ITEM_ID.toString(), name: 'Granola',
      caloriesPerServing: 250, servingSizeQuantity: 50, servingsUsed: 2, notes: 'meal note',
      servingSizeUnit: 'serving',
    });
    expect(untouched).toEqual(otherRow);
  });

  it('does not touch another user\'s meal', async () => {
    await del();
    const theirs = db.meals.docs.find((doc) => doc._id.equals(OTHER_USER_MEAL_ID));
    expect(theirs.ingredients).toEqual([savedRow]);
    for (const call of db.meals.calls) expect(call.filter.userId).toBe(userId);
  });

  it('answers 404 for a missing item and leaves meals alone', async () => {
    const res = await del(new ObjectId().toString());
    expect(res.code).toBe(404);
    expect(db.meals.calls).toEqual([]);
  });
});
