/**
 * The Kroger store chosen in Settings, kept in this browser only.
 *
 * Stored in localStorage as JSON {locationId, name, address}. A missing,
 * unparseable or old-shaped value counts as no choice.
 */

export const KROGER_STORE_KEY = 'kroger.store';

// The same rule the server applies to ?locationId (lib/validation.js).
const LOCATION_ID = /^[A-Za-z0-9]{1,20}$/;

/**
 * The saved store, or null when none is saved or the saved value is unusable.
 *
 * @returns {{locationId: string, name: string, address: string} | null}
 */
export function readKrogerStore() {
  let raw;
  try {
    raw = localStorage.getItem(KROGER_STORE_KEY);
  } catch {
    return null;
  }
  if (typeof raw !== 'string') return null;
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { locationId, name, address } = value;
  if (typeof locationId !== 'string' || !LOCATION_ID.test(locationId)) return null;
  if (typeof name !== 'string' || typeof address !== 'string') return null;
  return { locationId, name, address };
}

/**
 * Save the chosen store. Only locationId, name and address are kept.
 *
 * @param {{locationId: string, name?: string, address?: string}} store
 * @returns {{locationId: string, name: string, address: string}} What was saved
 */
export function saveKrogerStore({ locationId, name, address }) {
  const saved = {
    locationId: String(locationId ?? ''),
    name: typeof name === 'string' ? name : '',
    address: typeof address === 'string' ? address : '',
  };
  try {
    localStorage.setItem(KROGER_STORE_KEY, JSON.stringify(saved));
  } catch {
    // Storage blocked (private mode): the choice lasts for this page only.
  }
  return saved;
}

/** Forget the chosen store. */
export function clearKrogerStore() {
  try {
    localStorage.removeItem(KROGER_STORE_KEY);
  } catch {
    // Nothing to do: the value is unreachable either way.
  }
}

const isPrice = (value) => typeof value === 'number' && Number.isFinite(value);
const money = (value) => `$${value.toFixed(2)}`;

/**
 * The line a pantry card shows for a Kroger price answer.
 *
 * @param {object} product - {found:false} or {found:true, regularPrice, promoPrice}
 * @param {string} storeName - Name of the chosen store
 * @returns {string}
 */
export function formatKrogerPrice(product, storeName) {
  if (!product || product.found !== true) return `Not found at ${storeName}`;
  const regular = isPrice(product.regularPrice) ? product.regularPrice : null;
  const promo = isPrice(product.promoPrice) ? product.promoPrice : null;
  if (regular !== null) {
    return `Kroger ${storeName}: ${money(regular)}${promo !== null ? ` (sale ${money(promo)})` : ''}`;
  }
  if (promo !== null) return `Kroger ${storeName}: ${money(promo)} (sale)`;
  return `No price listed at ${storeName}`;
}
