/**
 * Works out the caller's client key (IP address) for the per-IP rate limits
 * of login, forgot-password and registration. The counters themselves, for
 * every limit, are kept in MongoDB by rateLimitStore.js.
 */

/**
 * Identify the caller. Vercel sets x-forwarded-for.
 *
 * @param {object} req - Request object
 * @returns {string} Client key
 */
export function getClientKey(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0];
  }
  return req.socket?.remoteAddress || 'unknown';
}
