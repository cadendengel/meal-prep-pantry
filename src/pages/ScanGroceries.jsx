import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AppNav from '../components/AppNav.jsx';
import BarcodeLookup from '../components/BarcodeLookup.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import ProductConfirmDialog from '../components/ProductConfirmDialog.jsx';
import { useToast } from '../components/Toast.jsx';
import { getPantry, createPantryIngredient, updatePantryIngredient } from '../utils/api.js';
import { knownUnit, isValidDensity } from '../utils/units.js';
import { normalizeGtin, sameBarcode } from '../../lib/gtin.js';

/** Dialog fields that Update fills from the saved item when the lookup has none. */
const PREFILL_FIELDS = [
  'name', 'brand', 'packageSize', 'servingSizeQuantity', 'caloriesPerServing',
  'proteinPerServing', 'carbsPerServing', 'fatPerServing', 'servingsPerContainer',
];

/** The product "Add by hand" opens: every value empty, the barcode filled. */
function emptyProduct(barcode) {
  return {
    barcode,
    name: null,
    brand: null,
    packageSize: null,
    servingSizeQuantity: null,
    servingSizeUnit: 'g',
    caloriesPerServing: null,
    proteinPerServing: null,
    carbsPerServing: null,
    fatPerServing: null,
    density: null,
    sourceLabel: 'Entered by hand',
    enteredByHand: true,
  };
}

/**
 * The ingredient fields of an edited product. Picked one by one: the dialog
 * hands back the whole product, which also carries perServingSource,
 * imageUrl and sourceLabel.
 */
function ingredientFields(edited) {
  const barcode = typeof edited.barcode === 'string' ? edited.barcode : '';
  return {
    name: edited.name,
    brand: edited.brand,
    barcode: normalizeGtin(barcode) ?? barcode,
    packageSize: edited.packageSize,
    servingSizeQuantity: edited.servingSizeQuantity,
    servingSizeUnit: knownUnit(edited.servingSizeUnit),
    caloriesPerServing: edited.caloriesPerServing,
    proteinPerServing: edited.proteinPerServing,
    carbsPerServing: edited.carbsPerServing,
    fatPerServing: edited.fatPerServing,
    servingsPerContainer: edited.servingsPerContainer ?? null,
  };
}

/**
 * What "Update {name}" sends: the saved item's fields overlaid by the edited
 * ones. PUT rewrites every field, so price, notes and productUrl must travel
 * with it or they are blanked. A blank name keeps the saved one.
 */
function updatePayload(target, edited) {
  const { id, _id, userId, createdAt, updatedAt, ...saved } = target;
  const fields = ingredientFields(edited);
  return {
    ...saved,
    ...fields,
    name: typeof fields.name === 'string' && fields.name.trim() ? fields.name : target.name,
    density: isValidDensity(edited.density) ? edited.density : (saved.density ?? null),
  };
}

/** "Name (package size)" for the duplicate prompt; old records may hold anything. */
function describeItem(item) {
  const name = typeof item?.name === 'string' && item.name ? item.name : 'This item';
  const size = typeof item?.packageSize === 'string' && item.packageSize.trim()
    ? ` (${item.packageSize.trim()})` : '';
  return `"${name}"${size}`;
}

/**
 * Scan groceries: look up, check and save one item after another. The
 * barcode field is ready for the next item after each save. A code already
 * on a saved item asks first: update that item, add a new size, or cancel.
 */
function ScanGroceries({ user, onLogout }) {
  const navigate = useNavigate();
  const toast = useToast();
  const inputRef = useRef(null);
  const nextKey = useRef(0);
  const [pantry, setPantry] = useState([]);
  // The duplicate check needs the pantry, so lookups wait for the first load.
  const [pantryLoading, setPantryLoading] = useState(true);
  const [added, setAdded] = useState([]);
  const [pending, setPending] = useState(null);
  const [duplicate, setDuplicate] = useState(null);
  const [notFoundCode, setNotFoundCode] = useState(null);
  const [fieldText, setFieldText] = useState('');
  const [saving, setSaving] = useState(false);
  const [refocus, setRefocus] = useState(0);
  const [barcodeReset, setBarcodeReset] = useState(0);

  const loadPantry = async () => {
    const items = await getPantry();
    setPantry(Array.isArray(items) ? items : []);
  };

  useEffect(() => {
    loadPantry()
      .catch((error) => toast.error(error.message || 'Could not load your items.'))
      .finally(() => setPantryLoading(false));
  }, []);

  // Only while the field still holds the code that was not found.
  const offerByHand = notFoundCode !== null && normalizeGtin(fieldText) === notFoundCode;

  const startProduct = (product) => {
    setNotFoundCode(null);
    const match = pantry.find((item) => sameBarcode(item?.barcode, product?.barcode));
    if (match) {
      setDuplicate({ product, match });
    } else {
      setPending({ product, mode: 'create' });
    }
  };

  const chooseUpdate = () => {
    const { product, match } = duplicate;
    setDuplicate(null);
    // Values the lookup has no answer for show the saved item's, so saving
    // does not blank them.
    const prefilled = { ...product };
    for (const field of PREFILL_FIELDS) {
      if (prefilled[field] === null || prefilled[field] === undefined || prefilled[field] === '') {
        prefilled[field] = match?.[field] ?? null;
      }
    }
    setPending({ product: prefilled, mode: 'update', target: match });
  };

  const chooseNewSize = () => {
    const { product } = duplicate;
    setDuplicate(null);
    setPending({ product, mode: 'create' });
  };

  // The lookup empties the field for a product it finds. A code added by hand
  // is still there, and the next one would be typed onto the end of it.
  const clearIfByHand = (product) => {
    if (product?.enteredByHand) setBarcodeReset((n) => n + 1);
  };

  const cancelDuplicate = () => {
    clearIfByHand(duplicate?.product);
    setDuplicate(null);
    focusBarcode();
  };

  const focusBarcode = () => setRefocus((n) => n + 1);

  // Back to the barcode field once no dialog is open and the field is enabled
  // again; the timeout lets the dialog's own focus restore run first.
  useEffect(() => {
    if (refocus === 0 || saving || pending || duplicate) return undefined;
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [refocus, saving, pending, duplicate]);

  const handleConfirm = async (edited) => {
    if (saving || !pending) return;
    const isUpdate = pending.mode === 'update';
    if (!isUpdate && (typeof edited.name !== 'string' || !edited.name.trim())) {
      toast.error('Item name is required.');
      return;
    }

    setSaving(true);
    try {
      const saved = isUpdate
        ? await updatePantryIngredient(pending.target.id, updatePayload(pending.target, edited))
        : await createPantryIngredient({
          ...ingredientFields(edited),
          density: isValidDensity(edited.density) ? edited.density : null,
        });
      clearIfByHand(pending.product);
      setPending(null);
      nextKey.current += 1;
      const key = nextKey.current;
      setAdded((current) => [{ key, item: saved }, ...current]);
      toast.success(`Saved ${saved.name}.`);
      focusBarcode();
      try {
        await loadPantry();
      } catch {
        // Keep matching against what we know: merge the saved item in.
        setPantry((current) => (isUpdate
          ? current.map((item) => (item?.id === saved.id ? saved : item))
          : [...current, saved]));
      }
    } catch (error) {
      toast.error(error.message || 'Could not save the item.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    clearIfByHand(pending?.product);
    setPending(null);
    focusBarcode();
  };

  return (
    <div className="page-container">
      <AppNav user={user} onLogout={onLogout} />

      <main className="main-content">
        <div className="dashboard-header">
          <h2>Scan groceries</h2>
          <button onClick={() => navigate('/items')} className="btn btn-secondary">
            Back to Items
          </button>
        </div>

        <p className="page-intro">
          Scan or type each barcode, check the values and save. The barcode field is ready for
          the next item straight after.
        </p>

        <div className="form-section">
          <BarcodeLookup
            onProduct={startProduct}
            onNotFound={(code) => setNotFoundCode(code)}
            onBarcodeChange={setFieldText}
            inputRef={inputRef}
            resetKey={barcodeReset}
            disabled={saving || pantryLoading}
          />
          {offerByHand && (
            <div className="form-actions">
              <button type="button" className="btn btn-secondary"
                onClick={() => startProduct(emptyProduct(notFoundCode))}>
                Add by hand
              </button>
            </div>
          )}
        </div>

        <section className="form-section">
          <h3>Added this session ({added.length})</h3>
          {added.length === 0 ? (
            <p className="empty-state">Scan or type a barcode to add your first item.</p>
          ) : (
            <ul className="scan-session-list">
              {added.map(({ key, item }) => (
                <li key={key} className="scan-session-item">
                  <span className="scan-session-name">
                    {item.name}
                    {typeof item.packageSize === 'string' && item.packageSize && (
                      <span className="scan-session-size"> · {item.packageSize}</span>
                    )}
                  </span>
                  <Link to="/items">Edit in items</Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      <ConfirmDialog
        open={duplicate !== null}
        title="Already in your items"
        message={duplicate ? `${describeItem(duplicate.match)} is already saved with this barcode.` : ''}
        confirmLabel={`Update ${duplicate?.match?.name ?? 'item'}`}
        tone="primary"
        secondaryLabel="Add as a new size"
        onSecondary={chooseNewSize}
        onConfirm={chooseUpdate}
        onCancel={cancelDuplicate}
      />

      <ProductConfirmDialog
        open={pending !== null}
        product={pending?.product ?? null}
        confirmLabel="Save to items"
        onConfirm={handleConfirm}
        onCancel={handleCancel}
      />
    </div>
  );
}

export default ScanGroceries;
