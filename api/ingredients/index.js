import { getIngredientsCollection } from '../../lib/mongodb.js';
import { authenticateRequest, sendError, sendSuccess } from '../../lib/auth.js';
import { validateIngredientPayload, buildIngredientFields } from '../../lib/validation.js';
import { recordSavedPrice } from '../../lib/priceHistory.js';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(204).end();
  }

  try {
    // Inside the try: the check reads the users collection, so a database
    // error is logged and answered with 500.
    const userId = await authenticateRequest(req);
    if (!userId) {
      return sendError(res, 401, 'Unauthorized');
    }

    const ingredients = await getIngredientsCollection();

    if (req.method === 'GET') {
      // An optional ?barcode= lookup lets the scanner check the pantry
      // before it calls an outside food database.
      const barcode = typeof req.query?.barcode === 'string' ? req.query.barcode.trim() : '';
      const filter = barcode ? { userId, barcode } : { userId };

      const rows = await ingredients.find(filter).sort({ name: 1 }).toArray();

      return sendSuccess(res, {
        ingredients: rows.map(({ _id, ...rest }) => ({ ...rest, id: _id.toString() })),
      });
    }

    if (req.method === 'POST') {
      const validationError = validateIngredientPayload(req.body);
      if (validationError) {
        return sendError(res, 400, validationError);
      }

      const fields = buildIngredientFields(req.body);
      const newIngredient = {
        userId,
        ...fields,
        priceHistory: recordSavedPrice([], fields),
        createdAt: new Date().toISOString(),
      };

      const result = await ingredients.insertOne(newIngredient);
      const { _id, ...rest } = newIngredient;

      return sendSuccess(res, {
        ingredient: { ...rest, id: result.insertedId.toString() },
      }, 201);
    }

    res.setHeader('Allow', 'GET, POST');
    return sendError(res, 405, 'Method not allowed');
  } catch (error) {
    console.error('Ingredients API error:', error);
    return sendError(res, 500, 'Internal server error');
  }
}
