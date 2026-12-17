import crypto from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import {
  getUsersCollection,
  getPasswordResetsCollection,
  getRateLimitsCollection,
} from '../../lib/mongodb.js';
import { sendError, sendSuccess } from '../../lib/auth.js';
import { sendMail } from '../../lib/mailer.js';
import { getClientKey } from '../../lib/rateLimit.js';
import { consumeWindow } from '../../lib/rateLimitStore.js';

const TOKEN_TTL_MINUTES = 30;
const EMAIL_COOLDOWN_MS = 60000;
const FORGOT_MAX_ATTEMPTS = 10;
const FORGOT_WINDOW_MS = 15 * 60 * 1000;

async function sendResetLink(user, origin) {
  // Only the hash is stored. A database reader cannot mint a reset link.
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

  const resets = await getPasswordResetsCollection();
  // One live token per user. A new request invalidates the previous one.
  await resets.deleteMany({ userId: user._id.toString() });
  await resets.insertOne({
    userId: user._id.toString(),
    tokenHash,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + TOKEN_TTL_MINUTES * 60 * 1000),
  });

  const link = `${origin}/reset-password?token=${token}`;

  await sendMail({
    to: user.email,
    subject: 'Reset your Meal Prep Pantry password',
    text:
      `Hello ${user.name},\n\n` +
      `Open this link to choose a new password:\n${link}\n\n` +
      `The link stops working in ${TOKEN_TTL_MINUTES} minutes.\n` +
      `If you did not ask for this, ignore this message. Your password stays the same.\n`,
  });
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendError(res, 405, 'Method not allowed');
  }

  // The response is identical whether or not the address exists, so that
  // this endpoint cannot be used to discover which emails are registered.
  const genericResponse = {
    message: 'If that email address has an account, a reset link is on its way.',
  };

  try {
    const { email } = req.body || {};
    if (!email || typeof email !== 'string') {
      return sendError(res, 400, 'Email is required');
    }

    // Per client IP. A limiter failure reaches the outer catch: the answer
    // stays generic and nothing is sent.
    const rateLimits = await getRateLimitsCollection();
    const { limited } = await consumeWindow(rateLimits, 'forgot:' + getClientKey(req), {
      max: FORGOT_MAX_ATTEMPTS,
      windowMs: FORGOT_WINDOW_MS,
    });
    if (limited) {
      // Still generic, so a rate limit does not leak anything either.
      return sendSuccess(res, genericResponse);
    }

    // One reset email per address per cooldown, whatever the IP. It runs
    // before the user lookup, for unknown addresses too, so it reveals nothing.
    const normalizedEmail = email.trim().toLowerCase();
    const cooldown = await consumeWindow(rateLimits, 'reset-email:' + normalizedEmail, {
      max: 1,
      windowMs: EMAIL_COOLDOWN_MS,
    });
    if (cooldown.limited) {
      return sendSuccess(res, genericResponse);
    }

    // In production the link must come from configuration: the Host header
    // is client-controlled. Without APP_ORIGIN no token is minted, and the
    // answer stays generic so it still reveals nothing about the address.
    const isProduction = process.env.VERCEL_ENV === 'production';
    const configuredOrigin = (process.env.APP_ORIGIN || '').trim();
    if (isProduction && !configuredOrigin) {
      console.error('[forgot-password] APP_ORIGIN is not set in production. No reset link was created.');
      return sendSuccess(res, genericResponse);
    }

    const users = await getUsersCollection();
    const user = await users.findOne({ email: normalizedEmail });

    if (!user) {
      return sendSuccess(res, genericResponse);
    }

    const origin = isProduction
      ? configuredOrigin
      : process.env.APP_ORIGIN || `https://${req.headers.host}`;

    // Not awaited: waiting for the writes and the mail server would make a
    // registered address answer later than an unknown one. waitUntil keeps the
    // Vercel function running until they finish.
    waitUntil(
      sendResetLink(user, origin).catch((error) => {
        console.error('Forgot password error:', error);
      })
    );

    return sendSuccess(res, genericResponse);
  } catch (error) {
    console.error('Forgot password error:', error);
    // Stay generic even on failure.
    return sendSuccess(res, genericResponse);
  }
}
