/**
 * Fixed-window rate limiting with the counters in MongoDB, so a limit holds
 * across serverless instances. Pass the collection from
 * getRateLimitsCollection().
 *
 * The rate_limit_ttl index removes a document after its expiresAt, but MongoDB
 * only runs that cleanup about once a minute. An expired document can
 * therefore still be there, so it is treated as absent.
 */

const DUPLICATE_KEY = 11000;

/**
 * Record an attempt and report whether the key is over the limit.
 *
 * The window starts at the first attempt and lasts windowMs.
 *
 * @param {object} collection - MongoDB rateLimits collection
 * @param {string} key - What is being limited
 * @param {{max: number, windowMs: number, now?: number}} options - now is in milliseconds
 * @returns {Promise<{limited: boolean, retryAfterSeconds: number}>}
 */
export async function consumeWindow(collection, key, { max, windowMs, now = Date.now() }) {
  const attempt = async () => {
    const entry = await collection.findOneAndUpdate(
      { _id: key, expiresAt: { $gt: new Date(now) } },
      { $inc: { count: 1 } },
      { returnDocument: 'after' }
    );

    if (entry) {
      const limited = entry.count > max;
      return {
        limited,
        retryAfterSeconds: limited ? Math.ceil((entry.expiresAt.getTime() - now) / 1000) : 0,
      };
    }

    // No live window for this key: start one. The expiresAt condition stops
    // this from resetting a window that a concurrent request has just opened:
    // the upsert then fails with a duplicate key and the attempt is retried.
    await collection.updateOne(
      { _id: key, expiresAt: { $lte: new Date(now) } },
      { $set: { count: 1, expiresAt: new Date(now + windowMs) } },
      { upsert: true }
    );
    return { limited: false, retryAfterSeconds: 0 };
  };

  try {
    return await attempt();
  } catch (error) {
    // A concurrent first attempt opened the window first. Count this one
    // against it.
    if (error.code !== DUPLICATE_KEY) throw error;
    return attempt();
  }
}

/**
 * Forget a key's window, so its next attempt starts a new one. A key with no
 * window is not an error.
 *
 * @param {object} collection - MongoDB rateLimits collection
 * @param {string} key - What is being limited
 * @returns {Promise<void>}
 */
export async function resetWindow(collection, key) {
  await collection.deleteOne({ _id: key });
}
