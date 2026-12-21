import { getProductsCollection, getRateLimitsCollection } from '../lib/mongodb.js';
import { authenticateRequest, sendError, sendSuccess } from '../lib/auth.js';
import { validateGtinQuery, validateZipQuery, validateKrogerPriceQuery } from '../lib/validation.js';
import { normalizeGtin } from '../lib/gtin.js';
import { getProduct } from '../lib/productLookup.js';
import { lookupLocations, lookupPrice } from '../lib/krogerLookup.js';

// GET /api/product?gtin={digits}: one product by barcode, from the shared
// products cache or, when that is missing or old, from the sources in
// lib/productLookup.js (Open Food Facts, FoodData Central, UPCitemdb).
// Answers {gtin, product, source, cached, stale, reason}; see getProduct.
//
// GET /api/product?zip={5 digits}: Kroger stores near a ZIP code, {locations}.
// GET /api/product?upc={8-14 digits}&locationId={id}: a product's price at
// one Kroger store, {product}. Both go through lib/krogerLookup.js; see there
// for the cache, the per-user limit and the error answers.
//
// Signed-in users only, so the endpoint is not an open proxy to the sources.
// This is the 12th function in api/, the most a Vercel Hobby deployment allows.
export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET');
    return res.status(204).end();
  }

  try {
    const userId = await authenticateRequest(req);
    if (!userId) {
      return sendError(res, 401, 'Unauthorized');
    }

    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return sendError(res, 405, 'Method not allowed');
    }

    // A query value can be a string or string[] depending on the runtime.
    const query = (name) => (Array.isArray(req.query?.[name]) ? req.query[name][0] : req.query?.[name]);

    if (query('zip') !== undefined) {
      const zip = query('zip');
      const zipError = validateZipQuery(zip);
      if (zipError) {
        return sendError(res, 400, zipError);
      }
      return sendKroger(res, await lookupLocations(zip, userId));
    }

    if (query('upc') !== undefined || query('locationId') !== undefined) {
      const upc = query('upc');
      const locationId = query('locationId');
      const priceError = validateKrogerPriceQuery(upc, locationId);
      if (priceError) {
        return sendError(res, 400, priceError);
      }
      return sendKroger(res, await lookupPrice(upc, locationId, userId));
    }

    const rawGtin = query('gtin');
    const validationError = validateGtinQuery(rawGtin);
    if (validationError) {
      return sendError(res, 400, validationError);
    }

    const gtin = normalizeGtin(rawGtin);
    const { product, source, cached, stale, reason } = await getProduct(gtin, {
      collection: await getProductsCollection(),
      rateLimits: await getRateLimitsCollection(),
    });

    return sendSuccess(res, { gtin, product, source, cached, stale, reason });
  } catch (error) {
    console.error('Product API error:', error);
    return sendError(res, 500, 'Internal server error');
  }
}

function sendKroger(res, { status, body, retryAfterSeconds }) {
  if (retryAfterSeconds !== undefined) {
    res.setHeader('Retry-After', String(retryAfterSeconds));
  }
  return res.status(status).json(body);
}
