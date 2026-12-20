import { getProductsCollection, getRateLimitsCollection } from '../lib/mongodb.js';
import { authenticateRequest, sendError, sendSuccess } from '../lib/auth.js';
import { validateGtinQuery } from '../lib/validation.js';
import { normalizeGtin } from '../lib/gtin.js';
import { getProduct } from '../lib/productLookup.js';

// GET /api/product?gtin={digits}: one product by barcode, from the shared
// products cache or, when that is missing or old, from the sources in
// lib/productLookup.js (Open Food Facts, FoodData Central, UPCitemdb).
// Answers {gtin, product, source, cached, stale, reason}; see getProduct.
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

    // The query value can be a string or string[] depending on the runtime.
    const rawGtin = Array.isArray(req.query?.gtin) ? req.query.gtin[0] : req.query?.gtin;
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
