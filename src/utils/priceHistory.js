const text = (value) => (typeof value === 'string' ? value : '');

// Lower price first; on a tie the earlier date, and a real date before a blank one.
function isCheaper(a, b) {
  if (a.price !== b.price) return a.price < b.price;
  if (!a.date || !b.date) return Boolean(a.date) && !b.date;
  return a.date < b.date;
}

/**
 * Sum up an item's stored price history for its card.
 *
 * Items saved before the history existed have none, and malformed entries
 * are skipped, so any stored value is safe to pass.
 *
 * @param {unknown} history - Stored entries { store, price, date }, oldest first
 * @returns {{lastByStore: Array, cheapest: object | null}} The latest entry of each
 *   store, sorted by store with '' last, and the cheapest entry
 */
export function summarizePrices(history) {
  const last = new Map();
  let cheapest = null;

  for (const raw of Array.isArray(history) ? history : []) {
    if (!Number.isFinite(raw?.price)) continue;
    const entry = { store: text(raw.store), price: raw.price, date: text(raw.date) };
    last.set(entry.store, entry);
    if (!cheapest || isCheaper(entry, cheapest)) cheapest = entry;
  }

  const lastByStore = [...last.values()].sort((a, b) => {
    if (!a.store || !b.store) return a.store ? -1 : 1;
    return a.store.localeCompare(b.store);
  });

  return { lastByStore, cheapest };
}
