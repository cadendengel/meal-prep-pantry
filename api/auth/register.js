import bcrypt from 'bcryptjs';
import { getUsersCollection, getRateLimitsCollection } from '../../lib/mongodb.js';
import { generateToken, sendError, sendSuccess } from '../../lib/auth.js';
import { MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES } from '../../lib/passwordRules.js';
import { trimUserName, validateUserName } from '../../lib/validation.js';
import { getClientKey } from '../../lib/rateLimit.js';
import { consumeWindow } from '../../lib/rateLimitStore.js';

const REGISTER_MAX_ATTEMPTS = 10;
const REGISTER_WINDOW_MS = 60 * 60 * 1000;

export default async function handler(req, res) {
  // The front end and the API are served from one origin, so no CORS
  // headers are needed. OPTIONS is answered for well-behaved clients.
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendError(res, 405, 'Method not allowed');
  }

  try {
    const { name, email, password } = req.body || {};

    // Validate input
    if (!name || !email || !password) {
      return sendError(res, 400, 'Name, email, and password are required');
    }

    if (typeof email !== 'string' || typeof password !== 'string' || typeof name !== 'string') {
      return sendError(res, 400, 'Name, email, and password must be text');
    }

    const nameError = validateUserName(name);
    if (nameError) {
      return sendError(res, 400, nameError);
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      return sendError(res, 400, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }

    if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
      return sendError(res, 400, `Password must be ${MAX_PASSWORD_BYTES} bytes or fewer`);
    }

    // Normalize once, then use the same value for the duplicate check and
    // the insert. Using different values lets " a@b.com" create a second
    // account for an address that already exists.
    const normalizedEmail = email.trim().toLowerCase();

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedEmail)) {
      return sendError(res, 400, 'Invalid email format');
    }

    // Per client IP, after validation so a 400 is not counted, and before the
    // duplicate check so probing for existing emails (409) is. A limiter
    // failure fails open: an outage must never block sign-ups.
    let limit = { limited: false, retryAfterSeconds: 0 };
    try {
      const rateLimits = await getRateLimitsCollection();
      limit = await consumeWindow(rateLimits, 'register:' + getClientKey(req), {
        max: REGISTER_MAX_ATTEMPTS,
        windowMs: REGISTER_WINDOW_MS,
      });
    } catch (error) {
      console.error('Registration rate limit failed:', error);
    }
    if (limit.limited) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      return sendError(res, 429, 'Too many sign-up attempts. Please try again later.');
    }

    const users = await getUsersCollection();

    // Check if user already exists
    const existingUser = await users.findOne({ email: normalizedEmail });
    if (existingUser) {
      return sendError(res, 409, 'Email already exists');
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user
    const newUser = {
      name: trimUserName(name),
      email: normalizedEmail,
      password: hashedPassword,
      createdAt: new Date().toISOString(),
    };

    let result;
    try {
      result = await users.insertOne(newUser);
    } catch (error) {
      // The unique index on email is the real guard. Two concurrent
      // registrations both pass the findOne check above, and one of them
      // loses here.
      if (error?.code === 11000) {
        return sendError(res, 409, 'Email already exists');
      }
      throw error;
    }

    // Generate token
    const token = generateToken(result.insertedId.toString());

    // Return user data (without password)
    return sendSuccess(res, {
      token,
      user: {
        id: result.insertedId.toString(),
        name: newUser.name,
        email: newUser.email,
      },
    }, 201);
  } catch (error) {
    console.error('Registration error:', error);
    return sendError(res, 500, 'Internal server error');
  }
}
