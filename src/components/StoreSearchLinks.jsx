import React, { useId, useState } from 'react';
import { SEARCH_STORES, buildStoreSearchUrl, isSearchStoreId } from '../utils/storeSearch.js';

export const LAST_STORE_KEY = 'storeSearch.lastStore';

function readLastStore() {
  try {
    const id = localStorage.getItem(LAST_STORE_KEY);
    return isSearchStoreId(id) ? id : null;
  } catch {
    return null;
  }
}

function saveLastStore(id) {
  try {
    localStorage.setItem(LAST_STORE_KEY, id);
  } catch {
    // Storage blocked (private mode): the pick still applies to this select.
  }
}

/**
 * A store picker with links to that store's own search for an item.
 *
 * Starts on `defaultStore` (the store of the item's Product URL) when it is
 * a known id, else on the store last picked in any of these selects, else on
 * the first store. 'Search barcode' shows only for a plausible barcode.
 */
function StoreSearchLinks({ name, brand, barcode, defaultStore }) {
  const selectId = useId();
  const [storeId, setStoreId] = useState(
    () => (isSearchStoreId(defaultStore) ? defaultStore : null) || readLastStore() || SEARCH_STORES[0].id,
  );
  const item = { name, brand, barcode };
  const nameUrl = buildStoreSearchUrl(storeId, item, 'name');
  const barcodeUrl = buildStoreSearchUrl(storeId, item, 'barcode');
  const label = typeof name === 'string' ? name.trim() : '';

  const choose = (id) => {
    setStoreId(id);
    saveLastStore(id);
  };

  return (
    <span className="store-search">
      <select
        id={selectId}
        aria-label={`Store to search for ${label}`}
        value={storeId}
        onChange={(e) => choose(e.target.value)}
      >
        {SEARCH_STORES.map((store) => (
          <option key={store.id} value={store.id}>{store.name}</option>
        ))}
      </select>
      {nameUrl && (
        <a href={nameUrl} target="_blank" rel="noopener noreferrer" className="product-link">Search name</a>
      )}
      {barcodeUrl && (
        <a href={barcodeUrl} target="_blank" rel="noopener noreferrer" className="product-link">Search barcode</a>
      )}
    </span>
  );
}

export default StoreSearchLinks;
