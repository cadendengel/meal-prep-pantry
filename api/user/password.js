import bcrypt from 'bcryptjs';
import { ObjectId } from 'mongodb';
import {
  getUsersCollection,
  getPasswordResetsCollection,
  getRateLimitsCollection,
} from '../../lib/mongodb.js';
import { authenticateRequest, sendError, sendSuccess, generateToken } from '../../lib/auth.js';
import { consumeWindow, resetWindow } from '../../lib/rateLimitStore.js';
import { MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES } from '../../lib/passwordRules.js';

const CHANGE_PASSWORD_MAX_ATTEMPTS = 10;
const CHANGE_PASSWORD_WINDOW_MS = 15 * 60 * 1000;

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendError(res, 405, 'Method not allowed');
  }

  try {
    const userId = await authenticateRequest(req);
    if (!userId || !ObjectId.isValid(userId)) {
      return sendError(res, 401, 'Unauthorized');
    }

    const { currentPassword, newPassword } = req.body || {};

    if (
      !currentPassword || typeof currentPassword !== 'string' ||
      !newPassword || typeof newPassword !== 'string'
    ) {
      return sendError(res, 400, 'Current and new password are required');
    }

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return sendError(res, 400, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }

    if (Buffer.byteLength(newPassword, 'utf8') > MAX_PASSWORD_BYTES) {
      return sendError(res, 400, `Password must be ${MAX_PASSWORD_BYTES} bytes or fewer`);
    }

    if (newPassword === currentPassword) {
      return sendError(res, 400, 'New password must be different from the current one');
    }

    const users = await getUsersCollection();
    const objectId = new ObjectId(userId);
    const user = await users.findOne({ _id: objectId });
    if (!user) {
      return sendError(res, 404, 'User not found');
    }

    // Counted before the compare, as login does, so once the limit is hit a
    // correct guess is refused too. A success clears the count. A limiter
    // failure fails open: the password check below still applies.
    const attemptKey = `change-password:${userId}`;
    let rateLimits;
    let limit = { limited: false, retryAfterSeconds: 0 };
    try {
      rateLimits = await getRateLimitsCollection();
      limit = await consumeWindow(rateLimits, attemptKey, {
        max: CHANGE_PASSWORD_MAX_ATTEMPTS,
        windowMs: CHANGE_PASSWORD_WINDOW_MS,
      });
    } catch (error) {
      console.error('Change password rate limit failed:', error);
    }
    if (limit.limited) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      return sendError(res, 429, 'Too many attempts. Please try again later.');
    }

    // 400, not 401: the client treats any 401 as an expired session and
    // signs the user out.
    const isCurrentPassword = await bcrypt.compare(currentPassword, user.password);
    if (!isCurrentPassword) {
      return sendError(res, 400, 'Current password is incorrect');
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    // Written before the token below is signed: lib/auth.js refuses tokens
    // issued (in whole seconds) before passwordChangedAt.
    const passwordChangedAt = new Date().toISOString();

    const updated = await users.findOneAndUpdate(
      { _id: objectId },
      { $set: { password: hashedPassword, passwordChangedAt } },
      { returnDocument: 'after', projection: { password: 0 } }
    );
    if (!updated) {
      return sendError(res, 404, 'User not found');
    }

    // A reset link emailed earlier must not undo this change.
    const resets = await getPasswordResetsCollection();
    await resets.deleteMany({ userId: updated._id.toString() });

    // The password has changed: a failed clear must not turn that into a 500.
    // Without a collection nothing was counted, so there is nothing to clear.
    if (rateLimits) {
      try {
        await resetWindow(rateLimits, attemptKey);
      } catch (error) {
        console.error('Change password rate limit reset failed:', error);
      }
    }

    return sendSuccess(res, {
      token: generateToken(userId),
      user: {
        id: updated._id.toString(),
        name: updated.name,
        email: updated.email,
      },
    });
  } catch (error) {
    console.error('Change password error:', error);
    return sendError(res, 500, 'Internal server error');
  }
}
