import React, { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AppNav from '../components/AppNav.jsx';
import BarcodeLookup from '../components/BarcodeLookup.jsx';
import ProductConfirmDialog from '../components/ProductConfirmDialog.jsx';
import { useToast } from '../components/Toast.jsx';
import { createPantryIngredient } from '../utils/api.js';
import { knownUnit, isValidDensity } from '../utils/units.js';
import { normalizeGtin } from '../../lib/gtin.js';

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
  };
}

/**
 * Scan groceries: look up, check and save one item after another. The
 * barcode field is ready for the next item after each save.
 */
function ScanGroceries({ user, onLogout }) {
  const navigate = useNavigate();
  const toast = useToast();
  const inputRef = useRef(null);
  const nextKey = useRef(0);
  const [added, setAdded] = useState([]);
  const [pending, setPending] = useState(null);
  const [notFoundCode, setNotFoundCode] = useState(null);
  const [saving, setSaving] = useState(false);

  const startProduct = (product) => {
    setNotFoundCode(null);
    setPending({ product, mode: 'create' });
  };

  const focusBarcode = () => {
    // After the dialog's own focus restore, which runs as it unmounts.
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleConfirm = async (edited) => {
    if (saving || !pending) return;
    if (typeof edited.name !== 'string' || !edited.name.trim()) {
      toast.error('Item name is required.');
      return;
    }

    const fields = ingredientFields(edited);
    setSaving(true);
    try {
      const saved = await createPantryIngredient({
        ...fields,
        density: isValidDensity(edited.density) ? edited.density : null,
      });
      setPending(null);
      nextKey.current += 1;
      const key = nextKey.current;
      setAdded((current) => [{ key, item: saved }, ...current]);
      toast.success(`Saved ${saved.name}.`);
      focusBarcode();
    } catch (error) {
      toast.error(error.message || 'Could not save the item.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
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
            inputRef={inputRef}
            disabled={saving}
          />
          {notFoundCode && (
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
                  <Link to="/items">Edit in pantry</Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      <ProductConfirmDialog
        open={pending !== null}
        product={pending?.product ?? null}
        confirmLabel="Save to pantry"
        onConfirm={handleConfirm}
        onCancel={handleCancel}
      />
    </div>
  );
}

export default ScanGroceries;
