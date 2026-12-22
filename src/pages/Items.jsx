import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AppNav from '../components/AppNav.jsx';
import BarcodeLookup from '../components/BarcodeLookup.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import StoreSearchLinks from '../components/StoreSearchLinks.jsx';
import { useToast } from '../components/Toast.jsx';
import { getPantry, createPantryIngredient, updatePantryIngredient, getKrogerPrice } from '../utils/api.js';
import { isPlausibleBarcode } from '../utils/foodFacts.js';
import { readKrogerStore, formatKrogerPrice } from '../utils/krogerStore.js';
import { useItemDelete } from '../hooks/useItemDelete.js';
import {
  listUnits, knownUnit, ML_PER_CUP, hasDensity, cupWeightFromDensity,
} from '../utils/units.js';
import { isSafeHttpUrl } from '../../lib/urlSafety.js';
import {
  INGREDIENT_NAME_MAX_LENGTH,
  INGREDIENT_BRAND_MAX_LENGTH,
  INGREDIENT_BARCODE_MAX_LENGTH,
  INGREDIENT_PACKAGE_SIZE_MAX_LENGTH,
  INGREDIENT_NOTES_MAX_LENGTH,
  PRODUCT_URL_MAX_LENGTH,
  STORE_MAX_LENGTH,
} from '../../lib/fieldLimits.js';
import { reportInvalidField } from '../utils/formValidation.js';
import { matchPantryItem } from '../utils/mealIngredient.js';
import { summarizePrices } from '../utils/priceHistory.js';
import { sortItems, ITEM_SORTS, DEFAULT_ITEM_SORT } from '../utils/sortItems.js';
import { storeIdFromUrl } from '../utils/storeSearch.js';
import { KNOWN_STORE_NAMES, storeAfterUrl } from '../utils/nutritionParser.js';

const EMPTY = {
  name: '', brand: '', barcode: '', packageSize: '',
  servingSizeQuantity: '', servingSizeUnit: 'g', servingsPerContainer: '',
  caloriesPerServing: '', proteinPerServing: '', carbsPerServing: '', fatPerServing: '',
  price: '', productUrl: '', store: '', notes: '', cupWeight: '',
};

const NUMERIC_FIELDS = [
  ['servingSizeQuantity', 'Serving size', '0.1'],
  ['servingsPerContainer', 'Servings per container', '0.1'],
  ['caloriesPerServing', 'Calories', '1'],
  ['proteinPerServing', 'Protein (g)', '0.1'],
  ['carbsPerServing', 'Carbs (g)', '0.1'],
  ['fatPerServing', 'Fat (g)', '0.1'],
  ['price', 'Price per container', '0.01'],
];

// The list error toast on screen, by id. Errors stay until dismissed, so without
// this each failed try would add one, and on a phone they cover Retry. Kept
// outside the page because toasts outlive it: the next visit replaces this one.
let loadToastId = null;

/** The last price paid per store and the cheapest one; nothing without a history. */
function PriceHistory({ history }) {
  const { lastByStore, cheapest } = summarizePrices(history);
  if (!cheapest) return null;
  const store = (entry) => entry.store || 'No store';
  const price = (entry) => `$${entry.price.toFixed(2)}`;
  return (
    <div className="price-history">
      <span>Last paid</span>
      {lastByStore.map((entry) => (
        <span key={entry.store}>
          {`${store(entry)}: ${price(entry)}${entry.date && ` on ${entry.date}`}`}
        </span>
      ))}
      <span className="price-history-cheapest">
        {`Cheapest I've paid: ${price(cheapest)} at ${store(cheapest)}${cheapest.date && ` (${cheapest.date})`}`}
      </span>
    </div>
  );
}

function Items({ user, onLogout }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  // The list never arrived, so `items` cannot say whether something is already saved.
  const [loadFailed, setLoadFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState(DEFAULT_ITEM_SORT);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  // An item the form would duplicate: { item, reason, payload } while the dialog asks.
  const [duplicate, setDuplicate] = useState(null);
  // Kroger prices shown on cards, by item id: { barcode, loading, line }.
  // Display only: never written to the item.
  const [krogerPrices, setKrogerPrices] = useState({});
  // The Product URL when its box took focus, to tell an edit from tabbing through.
  const urlAtFocus = useRef('');
  // The form as it is now, for load() to read after its wait.
  const formRef = useRef(form);
  formRef.current = form;
  // False once the user has left the page, for load() to read after its wait.
  const mounted = useRef(false);

  const clearLoadError = () => {
    toast.dismiss(loadToastId);
    loadToastId = null;
  };

  const showLoadError = (error) => {
    clearLoadError();
    loadToastId = toast.error(error.message || 'Could not load your items.');
  };

  useEffect(() => {
    mounted.current = true;
    load();
    return () => {
      mounted.current = false;
      clearLoadError();
    };
  }, []);

  const load = async () => {
    try {
      setLoading(true);
      const loaded = await getPantry();
      if (!mounted.current) return;
      setItems(loaded);
      setLoadFailed(false);
      clearLoadError();
      // /items?edit={id} opens that item's edit form; an unknown id is ignored.
      // Applied here once, not in an effect on items, so a later save never
      // overwrites what the user is typing. A Retry skips it once the form is in use.
      const editId = searchParams.get('edit');
      const found = editId ? loaded.find((i) => i?.id === editId) : null;
      if (found && formRef.current === EMPTY) startEdit(found);
    } catch (error) {
      if (!mounted.current) return;
      setLoadFailed(true);
      showLoadError(error);
    } finally {
      setLoading(false);
    }
  };

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return items;
    const text = (v) => (typeof v === 'string' ? v.toLowerCase() : '');
    return items.filter((i) =>
      [i?.name, i?.brand, i?.barcode].some((v) => text(v).includes(term))
    );
  }, [items, search]);

  const visible = useMemo(() => sortItems(filtered, sortKey), [filtered, sortKey]);

  const setField = (field, value) => setForm((prev) => ({ ...prev, [field]: value }));

  // Fills a blank Store when the user leaves the Product URL box. Not on each
  // key: a half-typed address already names a store ('https://w' gives 'W').
  const fillStoreFromUrl = (url) => {
    if (url === urlAtFocus.current) return;
    setForm((prev) => ({ ...prev, store: storeAfterUrl(prev.store, url) }));
  };

  const applyLookup = (found) => {
    setForm((prev) => ({
      ...prev,
      name: found.name || prev.name,
      brand: found.brand || prev.brand,
      barcode: found.barcode || prev.barcode,
      packageSize: typeof found.packageSize === 'string' && found.packageSize.trim()
        ? found.packageSize.trim() : prev.packageSize,
      servingSizeQuantity: found.servingSizeQuantity ?? prev.servingSizeQuantity,
      servingSizeUnit: found.servingSizeUnit || prev.servingSizeUnit,
      servingsPerContainer: found.servingsPerContainer ?? prev.servingsPerContainer,
      caloriesPerServing: found.caloriesPerServing ?? prev.caloriesPerServing,
      proteinPerServing: found.proteinPerServing ?? prev.proteinPerServing,
      carbsPerServing: found.carbsPerServing ?? prev.carbsPerServing,
      fatPerServing: found.fatPerServing ?? prev.fatPerServing,
      cupWeight: hasDensity(found.density) ? cupWeightFromDensity(found.density) : prev.cupWeight,
    }));
  };

  const startEdit = (item) => {
    setEditingId(item.id);
    setForm({
      ...EMPTY,
      ...Object.fromEntries(Object.entries(item).map(([k, v]) => [k, v ?? ''])),
      servingSizeUnit: knownUnit(item.servingSizeUnit),
      cupWeight: cupWeightFromDensity(item.density),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resetForm = () => {
    setEditingId(null);
    setForm(EMPTY);
    if (searchParams.has('edit')) {
      setSearchParams((params) => {
        const next = new URLSearchParams(params);
        next.delete('edit');
        return next;
      }, { replace: true });
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!form.name.trim()) {
      toast.error('Item name is required.');
      return;
    }
    if (form.productUrl && form.productUrl.trim() && !isSafeHttpUrl(form.productUrl.trim())) {
      toast.error('Product URL must be a full http:// or https:// address.');
      return;
    }

    const { cupWeight, ...fields } = form;
    const grams = String(cupWeight).trim() === '' ? NaN : Number(cupWeight);
    const payload = {
      ...fields,
      density: Number.isFinite(grams) && grams > 0 ? grams / ML_PER_CUP : null,
    };

    if (!editingId) {
      // Adding: ask before creating a second copy of an item that is already saved.
      let saved = items;
      if (loadFailed) {
        setSaving(true);
        try {
          saved = await getPantry();
        } catch (error) {
          showLoadError(error);
          return;
        } finally {
          setSaving(false);
        }
        setItems(saved);
        setLoadFailed(false);
        clearLoadError();
      }
      const match = matchPantryItem(payload, saved);
      if (match) {
        setDuplicate({ ...match, payload });
        return;
      }
    }

    setSaving(true);
    try {
      if (editingId) {
        const updated = await updatePantryIngredient(editingId, payload);
        setItems((current) => current.map((i) => (i.id === editingId ? updated : i)));
        toast.success(`Updated ${updated.name}.`);
      } else {
        const created = await createPantryIngredient(payload);
        setItems((current) => [...current, created]);
        toast.success(`Saved ${created.name}.`);
      }
      resetForm();
    } catch (error) {
      toast.error(error.message || 'Could not save the item.');
    } finally {
      setSaving(false);
    }
  };

  // Stable, because ConfirmDialog re-runs its focus effect when onCancel changes. Cancel leaves the form as it is.
  const cancelDuplicate = useCallback(() => setDuplicate(null), []);

  const addAnyway = async () => {
    const { payload } = duplicate;
    setDuplicate(null);
    setSaving(true);
    try {
      const created = await createPantryIngredient(payload);
      setItems((current) => [...current, created]);
      toast.success(`Saved ${created.name}.`);
      resetForm();
    } catch (error) {
      toast.error(error.message || 'Could not save the item.');
    } finally {
      setSaving(false);
    }
  };

  const updateMatch = async () => {
    const { item, payload } = duplicate;
    setDuplicate(null);
    // PUT replaces every field, so the form's filled values go over the item's own.
    // A blank form field keeps what the item has (its price, say); the unit only
    // follows the form when the form gives a serving size.
    const filled = Object.fromEntries(
      Object.entries(payload).filter(([field, value]) => (
        value !== '' && value !== null && value !== undefined
        && !(field === 'servingSizeUnit' && String(payload.servingSizeQuantity).trim() === '')
      ))
    );
    setSaving(true);
    try {
      const updated = await updatePantryIngredient(item.id, {
        ...item,
        ...filled,
        servingSizeUnit: knownUnit(filled.servingSizeUnit ?? item.servingSizeUnit),
      });
      setItems((current) => current.map((i) => (i.id === item.id ? updated : i)));
      toast.success(`Updated ${updated.name}.`);
      resetForm();
    } catch (error) {
      toast.error(error.message || 'Could not update the item.');
    } finally {
      setSaving(false);
    }
  };

  const showKrogerPrice = async (item) => {
    // Read at click time, so a store chosen in Settings applies without a reload.
    const store = readKrogerStore();
    if (!store) {
      toast.error('Choose a Kroger store in Settings first.');
      return;
    }
    const barcode = item.barcode;
    setKrogerPrices((prev) => ({ ...prev, [item.id]: { ...prev[item.id], barcode, loading: true } }));
    let line = krogerPrices[item.id]?.barcode === barcode ? krogerPrices[item.id]?.line : undefined;
    try {
      const product = await getKrogerPrice(barcode.trim(), store.locationId);
      line = formatKrogerPrice(product, store.name || store.locationId);
    } catch (error) {
      toast.error(error.message || 'Could not reach Kroger.');
    } finally {
      setKrogerPrices((prev) => ({ ...prev, [item.id]: { barcode, loading: false, line } }));
    }
  };

  const { requestDelete, dialogProps } = useItemDelete({
    onDeleted: (item) => {
      setItems((current) => current.filter((i) => i.id !== item.id));
      if (editingId === item.id) resetForm();
    },
  });

  return (
    <div className="page-container">
      <AppNav user={user} onLogout={onLogout} />

      <main className="main-content">
        <div className="dashboard-header">
          <h2>Items</h2>
          <div className="meal-actions">
            <button onClick={() => navigate('/pantry/scan')} className="btn btn-primary">
              Scan groceries
            </button>
            <button onClick={() => navigate('/dashboard')} className="btn btn-secondary">
              Back to Meals
            </button>
          </div>
        </div>

        <p className="page-intro">
          Save an item once and use it in any meal. Editing an item updates every meal that uses it.
        </p>

        <form onSubmit={handleSubmit} onInvalidCapture={reportInvalidField(toast)} className="meal-form">
          <div className="form-section">
            <h3>{editingId ? 'Edit item' : 'Add an item'}</h3>

            {!editingId && <BarcodeLookup onFound={applyLookup} disabled={saving} />}

            <div className="form-row form-row-3">
              <div className="form-group">
                <label htmlFor="pantry-name">Name <span className="required">*</span></label>
                <input id="pantry-name" type="text" value={form.name} maxLength={INGREDIENT_NAME_MAX_LENGTH}
                  onChange={(e) => setField('name', e.target.value)} required />
              </div>
              <div className="form-group">
                <label htmlFor="pantry-brand">Brand</label>
                <input id="pantry-brand" type="text" value={form.brand} maxLength={INGREDIENT_BRAND_MAX_LENGTH}
                  onChange={(e) => setField('brand', e.target.value)} />
              </div>
              <div className="form-group">
                <label htmlFor="pantry-barcode">Barcode</label>
                <input id="pantry-barcode" type="text" inputMode="numeric" value={form.barcode}
                  maxLength={INGREDIENT_BARCODE_MAX_LENGTH}
                  onChange={(e) => setField('barcode', e.target.value.replace(/\D/g, ''))} />
              </div>
            </div>

            <div className="form-row form-row-1">
              <div className="form-group">
                <label htmlFor="pantry-packageSize">Package size</label>
                <input id="pantry-packageSize" type="text" value={form.packageSize}
                  maxLength={INGREDIENT_PACKAGE_SIZE_MAX_LENGTH} placeholder="e.g. 18 oz"
                  onChange={(e) => setField('packageSize', e.target.value)} />
              </div>
            </div>

            <div className="form-row form-row-3">
              <div className="form-group">
                <label htmlFor="pantry-servingSizeQuantity">Serving size</label>
                <input id="pantry-servingSizeQuantity" type="number" min="0" step="any"
                  value={form.servingSizeQuantity}
                  onChange={(e) => setField('servingSizeQuantity', e.target.value)}
                  onWheel={(e) => e.currentTarget.blur()} />
              </div>
              <div className="form-group">
                <label htmlFor="pantry-servingSizeUnit">Unit</label>
                <select id="pantry-servingSizeUnit" value={form.servingSizeUnit}
                  onChange={(e) => setField('servingSizeUnit', e.target.value)}>
                  {listUnits().map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="pantry-servingsPerContainer">Servings per container</label>
                <input id="pantry-servingsPerContainer" type="number" min="0" step="any"
                  value={form.servingsPerContainer}
                  onChange={(e) => setField('servingsPerContainer', e.target.value)}
                  onWheel={(e) => e.currentTarget.blur()} />
              </div>
            </div>

            <div className="form-row form-row-4">
              {NUMERIC_FIELDS.slice(2, 6).map(([field, label, step]) => (
                <div className="form-group" key={field}>
                  <label htmlFor={`pantry-${field}`}>{label}</label>
                  <input id={`pantry-${field}`} type="number" min="0" step="any"
                    value={form[field]}
                    onChange={(e) => setField(field, e.target.value)}
                    onWheel={(e) => e.currentTarget.blur()} />
                </div>
              ))}
            </div>

            <div className="form-row form-row-3">
              <div className="form-group">
                <label htmlFor="pantry-price">Price per container</label>
                <input id="pantry-price" type="number" min="0" step="0.01" value={form.price}
                  onChange={(e) => setField('price', e.target.value)}
                  onWheel={(e) => e.currentTarget.blur()} placeholder="0.00" />
              </div>
              <div className="form-group">
                <label htmlFor="pantry-productUrl">Product URL</label>
                <input id="pantry-productUrl" type="url" value={form.productUrl} maxLength={PRODUCT_URL_MAX_LENGTH}
                  onFocus={(e) => { urlAtFocus.current = e.target.value; }}
                  onBlur={(e) => fillStoreFromUrl(e.target.value)}
                  onChange={(e) => setField('productUrl', e.target.value)} placeholder="https://..." />
                {form.productUrl && form.productUrl.trim() && !isSafeHttpUrl(form.productUrl.trim()) && (
                  <span className="field-hint field-hint-error">Use a full http:// or https:// address.</span>
                )}
              </div>
              <div className="form-group">
                <label htmlFor="pantry-store">Store</label>
                <input id="pantry-store" type="text" value={form.store} maxLength={STORE_MAX_LENGTH}
                  list="pantry-storeList" placeholder="e.g. Costco"
                  onChange={(e) => setField('store', e.target.value)} />
                <datalist id="pantry-storeList">
                  {KNOWN_STORE_NAMES.map((name) => <option key={name} value={name} />)}
                </datalist>
              </div>
            </div>

            <div className="form-row form-row-1">
              <div className="form-group">
                <label htmlFor="pantry-cupWeight">Weight of 1 cup (g)</label>
                <input id="pantry-cupWeight" type="number" min="0" step="any"
                  value={form.cupWeight}
                  onChange={(e) => setField('cupWeight', e.target.value)}
                  onWheel={(e) => e.currentTarget.blur()} />
                <span className="field-hint">Lets grams and cups of this ingredient convert. Leave empty if unknown.</span>
              </div>
            </div>

            <div className="form-row form-row-1">
              <div className="form-group">
                <label htmlFor="pantry-notes">Notes</label>
                <input id="pantry-notes" type="text" value={form.notes} maxLength={INGREDIENT_NOTES_MAX_LENGTH}
                  onChange={(e) => setField('notes', e.target.value)} />
              </div>
            </div>

            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={saving || loading}>
                {saving ? 'Saving...' : editingId ? 'Save changes' : 'Add item'}
              </button>
              {editingId && (
                <button type="button" className="btn btn-secondary" onClick={resetForm} disabled={saving}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        </form>

        <div className="dashboard-header">
          <h3>Your items{!loadFailed && ` (${items.length})`}</h3>
        </div>

        <div className="filter-bar">
          <div className="search-box">
            <label className="visually-hidden" htmlFor="pantry-search-list">Search items</label>
            <input id="pantry-search-list" type="text" placeholder="Search items"
              value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>

          <div className="form-group filter-sort">
            <label htmlFor="items-sort">Sort by</label>
            <select id="items-sort" value={sortKey} onChange={(e) => setSortKey(e.target.value)}>
              {ITEM_SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="loading">Loading items...</div>
        ) : loadFailed ? (
          <div className="form-section list-load-error">
            <div className="error-message">Could not load your items.</div>
            <button type="button" className="btn btn-primary" onClick={load}>
              Retry
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <p className="empty-state">
            {items.length === 0 ? 'Nothing saved yet. Add your first item above.' : 'No match for that search.'}
          </p>
        ) : (
          <div className="meals-grid">
            {visible.map((item) => (
              <div key={item.id} className="meal-card">
                <h3><Link to={`/items/${encodeURIComponent(item.id)}`}>{item.name}</Link></h3>
                {item.brand && <p className="meal-notes">{item.brand}</p>}
                {typeof item.packageSize === 'string' && item.packageSize && (
                  <p className="meal-notes">Package: {item.packageSize}</p>
                )}
                <div className="meal-meta">
                  <span>
                    {item.caloriesPerServing ?? '–'} cal · {item.proteinPerServing ?? '–'}g P ·{' '}
                    {item.carbsPerServing ?? '–'}g C · {item.fatPerServing ?? '–'}g F
                  </span>
                  {Number(item.servingSizeQuantity) > 0 && (
                    <span>per {item.servingSizeQuantity} {item.servingSizeUnit}</span>
                  )}
                  {item.price != null && <span>${Number(item.price).toFixed(2)} per container</span>}
                  {hasDensity(item.density) && <span>1 cup ≈ {cupWeightFromDensity(item.density)} g</span>}
                </div>
                <PriceHistory history={item.priceHistory} />
                <StoreSearchLinks
                  name={item.name}
                  brand={item.brand}
                  barcode={item.barcode}
                  defaultStore={storeIdFromUrl(item.productUrl)}
                />
                {krogerPrices[item.id]?.line && krogerPrices[item.id].barcode === item.barcode && (
                  <p className="kroger-price">{krogerPrices[item.id].line}</p>
                )}
                <div className="meal-actions">
                  <button onClick={() => navigate(`/items/${encodeURIComponent(item.id)}`)} className="btn btn-secondary">
                    View
                  </button>
                  <button onClick={() => startEdit(item)} className="btn btn-secondary">Edit</button>
                  {isPlausibleBarcode(item.barcode) && (
                    <button type="button" onClick={() => showKrogerPrice(item)} className="btn btn-secondary"
                      disabled={Boolean(krogerPrices[item.id]?.loading)}>
                      Kroger price
                    </button>
                  )}
                  <button onClick={() => requestDelete(item)} className="btn btn-danger">Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      <ConfirmDialog
        open={duplicate !== null}
        title="Already in your pantry"
        message={`"${duplicate?.item?.name ?? ''}" is already in your pantry (${duplicate?.reason === 'barcode' ? 'same barcode' : 'same name'}). Update it with these values, or add this as a separate item?`}
        confirmLabel={`Update ${duplicate?.item?.name ?? ''}`}
        secondaryLabel="Add anyway"
        cancelLabel="Cancel"
        tone="primary"
        onConfirm={updateMatch}
        onSecondary={addAnyway}
        onCancel={cancelDuplicate}
      />

      <ConfirmDialog {...dialogProps} />
    </div>
  );
}

export default Items;
