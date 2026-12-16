import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { getUsersCollection } from './mongodb.js';

if (!process.env.JWT_SECRET) {
  throw new Error('Please add your JWT_SECRET to .env.local');
}

const JWT_SECRET = process.env.JWT_SECRET;

/**
 * Generate JWT token for user
 */
export function generateToken(userId) {
  return jwt.sign({ userId }, JWT_SECRET, { expiresIn: '30d' });
}

/**
 * Verify JWT token
 */
export function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch (error) {
    return null;
  }
}

/**
 * Extract token from Authorization header
 */
export function extractToken(authHeader) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  return authHeader.substring(7);
}

/**
 * Middleware to verify authentication.
 * Resolves to the user ID if authenticated, null otherwise.
 * A token issued before the account's last password reset is rejected,
 * and so is a token whose account no longer exists. Database errors are
 * thrown to the caller.
 */
export async function authenticateRequest(req) {
  const authHeader = req.headers.authorization;
  const token = extractToken(authHeader);

  if (!token) {
    return null;
  }

  const decoded = verifyToken(token);
  if (!decoded) {
    return null;
  }

  const { userId } = decoded;
  if (typeof userId !== 'string' || !ObjectId.isValid(userId)) {
    return null;
  }

  const users = await getUsersCollection();
  const user = await users.findOne(
    { _id: new ObjectId(userId) },
    { projection: { passwordChangedAt: 1 } }
  );
  if (!user) {
    return null;
  }

  // Records saved by older versions have no passwordChangedAt: the user
  // never reset, so the token is accepted. Whole seconds are compared, so
  // the token the reset itself returns (same second) stays valid.
  const { passwordChangedAt } = user;
  if (passwordChangedAt != null) {
    const changedAtMs =
      passwordChangedAt instanceof Date
        ? passwordChangedAt.getTime()
        : Date.parse(passwordChangedAt);
    if (Number.isFinite(changedAtMs)) {
      const changedAtSeconds = Math.floor(changedAtMs / 1000);
      if (typeof decoded.iat !== 'number' || decoded.iat < changedAtSeconds) {
        return null;
      }
    }
  }

  return userId;
}

/**
 * Send error response
 */
export function sendError(res, statusCode, message) {
  return res.status(statusCode).json({ error: message });
}

/**
 * Send success response
 */
export function sendSuccess(res, data, statusCode = 200) {
  return res.status(statusCode).json(data);
}
