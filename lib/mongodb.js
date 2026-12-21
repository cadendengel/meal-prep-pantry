import { MongoClient } from 'mongodb';

if (!process.env.MONGODB_URI) {
  throw new Error('Please add your MONGODB_URI to .env.local');
}

const uri = process.env.MONGODB_URI;
const options = {};

let client;
let clientPromise;

if (process.env.NODE_ENV === 'development') {
  // In development mode, use a global variable so that the value
  // is preserved across module reloads caused by HMR (Hot Module Replacement).
  if (!global._mongoClientPromise) {
    client = new MongoClient(uri, options);
    global._mongoClientPromise = client.connect();
  }
  clientPromise = global._mongoClientPromise;
} else {
  // In production mode, it's best to not use a global variable.
  client = new MongoClient(uri, options);
  clientPromise = client.connect();
}

// Export a module-scoped MongoClient promise. By doing this in a
// separate module, the client can be shared across functions.
export default clientPromise;

/**
 * Get database instance
 */
export async function getDatabase() {
  const client = await clientPromise;
  return client.db(process.env.MONGODB_DB?.trim() || 'mealprep');
}

// Index creation runs once per warm serverless instance. The promise is
// cached so that concurrent requests share one round trip.
let indexPromise = null;

/**
 * Create the indexes the queries depend on.
 *
 * - users.email is unique. It stops two concurrent registrations from
 *   creating duplicate accounts for one address.
 * - meals.userId backs every meal query. Without it each query scans the
 *   whole collection.
 */
async function ensureIndexes() {
  const db = await getDatabase();

  await Promise.all([
    db.collection('users').createIndex({ email: 1 }, { unique: true, name: 'email_unique' }),
    db.collection('meals').createIndex({ userId: 1, updatedAt: -1 }, { name: 'userId_updatedAt' }),
    db.collection('ingredients').createIndex({ userId: 1, name: 1 }, { name: 'userId_name' }),
    db.collection('ingredients').createIndex({ userId: 1, barcode: 1 }, { name: 'userId_barcode' }),
    // Reset tokens expire on their own. Mongo removes each document once
    // expiresAt passes, so no cleanup job is needed.
    db.collection('passwordResets').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'reset_ttl' }),
    db.collection('passwordResets').createIndex({ tokenHash: 1 }, { name: 'reset_token' }),
    // Rate limit windows are cleaned up the same way.
    db.collection('rateLimits').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'rate_limit_ttl' }),
    // So are the cached Kroger store and price answers.
    db.collection('krogerCache').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'kroger_cache_ttl' }),
  ]);
}

/**
 * Create indexes at most once per instance.
 *
 * A failure here must not fail the request, so the error is logged and the
 * cached promise is cleared to allow a later retry.
 */
function ensureIndexesOnce() {
  if (!indexPromise) {
    indexPromise = ensureIndexes().catch((error) => {
      console.error('Index creation failed:', error);
      indexPromise = null;
    });
  }
  return indexPromise;
}

/**
 * Get users collection
 */
export async function getUsersCollection() {
  const db = await getDatabase();
  await ensureIndexesOnce();
  return db.collection('users');
}

/**
 * Get meals collection
 */
export async function getMealsCollection() {
  const db = await getDatabase();
  await ensureIndexesOnce();
  return db.collection('meals');
}

/**
 * Get pantry ingredients collection
 */
export async function getIngredientsCollection() {
  const db = await getDatabase();
  await ensureIndexesOnce();
  return db.collection('ingredients');
}

/**
 * Get password reset tokens collection
 */
export async function getPasswordResetsCollection() {
  const db = await getDatabase();
  await ensureIndexesOnce();
  return db.collection('passwordResets');
}

/**
 * Get rate limit counters collection
 */
export async function getRateLimitsCollection() {
  const db = await getDatabase();
  await ensureIndexesOnce();
  return db.collection('rateLimits');
}

/**
 * Get the products cache collection. It is shared by all users and holds
 * only public product data (no userId): one document per product, keyed by
 * _id = GTIN-14, so it needs no index of its own.
 */
export async function getProductsCollection() {
  const db = await getDatabase();
  await ensureIndexesOnce();
  return db.collection('products');
}

/**
 * Get the Kroger lookup cache collection. It is shared by all users and holds
 * only Kroger's public store and price data (no userId): documents are
 * {_id: key, value, expiresAt}, removed by the kroger_cache_ttl index.
 */
export async function getKrogerCacheCollection() {
  const db = await getDatabase();
  await ensureIndexesOnce();
  return db.collection('krogerCache');
}
