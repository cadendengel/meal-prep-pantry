import { ObjectId } from 'mongodb';
import { getIngredientsCollection, getMealsCollection } from '../lib/mongodb.js';
import { authenticateRequest, sendError, sendSuccess } from '../lib/auth.js';
import { validateIngredientPayload, buildIngredientFields, buildMealIngredient } from '../lib/validation.js';
import { snapshotItemInRows } from '../lib/mealItems.js';
import { recordSavedPrice } from '../lib/priceHistory.js';

// Before an item is deleted, write its current values into every meal row
// that links to it, so those meals keep the totals they showed (the stored
// row is otherwise the copy from the meal's last save). Snapshotted rows go
// through buildMealIngredient, so they are stored as a meal save would.
async function snapshotItemIntoMeals(userId, id, item) {
  const meals = await getMealsCollection();
  const linked = await meals.find({ userId, 'ingredients.itemId': id }).toArray();
  for (const meal of linked) {
    const rows = snapshotItemInRows(meal.ingredients, item, id);
    if (!rows) continue;
    const ingredients = rows.map((row) => (row && row.itemId === id ? buildMealIngredient(row) : row));
    await meals.findOneAndUpdate({ _id: meal._id, userId }, { $set: { ingredients } });
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, PUT, DELETE');
    return res.status(204).end();
  }

  try {
    const userId = await authenticateRequest(req);
    if (!userId) {
      return sendError(res, 401, 'Unauthorized');
    }

    const rawId = req.query?.id;
    const id = Array.isArray(rawId) ? rawId[0] : rawId;

    if (!id || !ObjectId.isValid(id)) {
      return sendError(res, 400, 'Invalid ingredient ID');
    }

    const objectId = new ObjectId(id);
    const ingredients = await getIngredientsCollection();

    if (req.method === 'GET') {
      const found = await ingredients.findOne({ _id: objectId, userId });
      if (!found) {
        return sendError(res, 404, 'Ingredient not found');
      }
      const { _id, ...rest } = found;
      return sendSuccess(res, { ingredient: { ...rest, id: _id.toString() } });
    }

    if (req.method === 'PUT') {
      const validationError = validateIngredientPayload(req.body);
      if (validationError) {
        return sendError(res, 400, validationError);
      }

      // The price history grows from the stored one; a client-sent one is ignored.
      const stored = await ingredients.findOne({ _id: objectId, userId });
      if (!stored) {
        return sendError(res, 404, 'Ingredient not found');
      }

      const fields = buildIngredientFields(req.body);
      const updated = await ingredients.findOneAndUpdate(
        { _id: objectId, userId },
        { $set: { ...fields, priceHistory: recordSavedPrice(stored.priceHistory, fields) } },
        { returnDocument: 'after' }
      );

      if (!updated) {
        return sendError(res, 404, 'Ingredient not found');
      }

      const { _id, ...rest } = updated;
      return sendSuccess(res, { ingredient: { ...rest, id: _id.toString() } });
    }

    if (req.method === 'DELETE') {
      const item = await ingredients.findOne({ _id: objectId, userId });
      if (!item) {
        return sendError(res, 404, 'Ingredient not found');
      }
      await snapshotItemIntoMeals(userId, id, item);

      const result = await ingredients.deleteOne({ _id: objectId, userId });
      if (result.deletedCount === 0) {
        return sendError(res, 404, 'Ingredient not found');
      }
      return sendSuccess(res, { message: 'Ingredient deleted successfully' });
    }

    res.setHeader('Allow', 'GET, PUT, DELETE');
    return sendError(res, 405, 'Method not allowed');
  } catch (error) {
    console.error('Ingredient API error:', error);
    return sendError(res, 500, 'Internal server error');
  }
}
