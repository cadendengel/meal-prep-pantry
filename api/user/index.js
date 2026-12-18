import bcrypt from 'bcryptjs';
import { ObjectId } from 'mongodb';
import {
  getUsersCollection,
  getMealsCollection,
  getIngredientsCollection,
  getPasswordResetsCollection,
  getRateLimitsCollection,
} from '../../lib/mongodb.js';
import { authenticateRequest, sendError, sendSuccess } from '../../lib/auth.js';
import { consumeWindow, resetWindow } from '../../lib/rateLimitStore.js';

const DELETE_ACCOUNT_MAX_ATTEMPTS = 10;
const DELETE_ACCOUNT_WINDOW_MS = 15 * 60 * 1000;

/**
 * Delete every record that belongs to one user.
 *
 * Runs one delete after another, with the user record last: if a step
 * fails, the account still exists and the user can sign in and retry.
 * Every filter is built from the authenticated userId only.
 *
 * @param {string} userId - Authenticated user id (string form)
 * @returns {Promise<{meals: number, ingredients: number}>} Deleted counts
 */
async function deleteAccountData(userId) {
  const meals = await (await getMealsCollection()).deleteMany({ userId });
  const ingredients = await (await getIngredientsCollection()).deleteMany({ userId });
  await (await getPasswordResetsCollection()).deleteMany({ userId });
  await (await getUsersCollection()).deleteOne({ _id: new ObjectId(userId) });
  return { meals: meals.deletedCount, ingredients: ingredients.deletedCount };
}

/**
 * DELETE /api/user {password}: permanently delete the signed-in account,
 * its meals, its pantry items and any pending reset links.
 */
export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'DELETE');
    return res.status(204).end();
  }

  if (req.method !== 'DELETE') {
    res.setHeader('Allow', 'DELETE');
    return sendError(res, 405, 'Method not allowed');
  }

  try {
    const userId = await authenticateRequest(req);
    if (!userId) {
      return sendError(res, 401, 'Unauthorized');
    }

    const { password } = req.body && typeof req.body === 'object' ? req.body : {};
    if (typeof password !== 'string' || !password) {
      return sendError(res, 400, 'Password is required');
    }

    const users = await getUsersCollection();
    const user = await users.findOne({ _id: new ObjectId(userId) });
    if (!user) {
      return sendError(res, 404, 'User not found');
    }

    // Every attempt counts, as on login, so a correct guess cannot slip
    // through once the limit is reached. A limiter failure fails open: the
    // password check below still applies.
    const rateKey = `delete-account:${userId}`;
    let rateLimits;
    let limit = { limited: false, retryAfterSeconds: 0 };
    try {
      rateLimits = await getRateLimitsCollection();
      limit = await consumeWindow(rateLimits, rateKey, {
        max: DELETE_ACCOUNT_MAX_ATTEMPTS,
        windowMs: DELETE_ACCOUNT_WINDOW_MS,
      });
    } catch (error) {
      console.error('Delete account rate limit failed:', error);
    }
    if (limit.limited) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      return sendError(res, 429, 'Too many attempts. Please try again later.');
    }

    // 400, not 401: the client treats a 401 as an expired session and
    // signs the user out.
    const isValidPassword =
      typeof user.password === 'string' && (await bcrypt.compare(password, user.password));
    if (!isValidPassword) {
      return sendError(res, 400, 'Password is incorrect');
    }

    const deleted = await deleteAccountData(userId);

    // The account is gone: a failed clear must not turn that into a 500.
    // Without a collection nothing was counted, so there is nothing to clear.
    if (rateLimits) {
      try {
        await resetWindow(rateLimits, rateKey);
      } catch (error) {
        console.error('Delete account rate limit reset failed:', error);
      }
    }

    return sendSuccess(res, { deleted });
  } catch (error) {
    console.error('Delete account error:', error);
    return sendError(res, 500, 'Internal server error');
  }
}
