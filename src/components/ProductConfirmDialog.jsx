import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useModalFocus } from '../hooks/useModalFocus.js';
import { listUnits, knownUnit } from '../utils/units.js';
import { caloriesMismatch } from '../utils/macroCheck.js';
import { parseNutritionLabel, hasValidNutritionData } from '../utils/nutritionParser.js';
import { recognizeLabelText, LABEL_UNREADABLE_MESSAGE } from '../utils/labelOcr.js';
import { useToast } from './Toast.jsx';
import { INGREDIENT_NAME_MAX_LENGTH, INGREDIENT_BRAND_MAX_LENGTH } from '../../lib/fieldLimits.js';

const DEFAULT_SOURCE = 'Open Food Facts';

function isHttpsUrl(value) {
  if (typeof value !== 'string' || value === '') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function toText(value) {
  return value === null || value === undefined ? '' : String(value);
}

function parseNumber(text) {
  if (text.trim() === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function parseText(text) {
  const trimmed = text.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * The fields, mounted only while the dialog is open so each opening starts
 * from the product it was given.
 */
function ProductConfirmBody({ product, onConfirm, onCancel, confirmLabel }) {
  const dialogRef = useRef(null);
  const id = useId();
  const fieldId = (name) => `${id}-${name}`;

  const [name, setName] = useState(toText(product.name));
  const [brand, setBrand] = useState(toText(product.brand));
  const [packageSize, setPackageSize] = useState(toText(product.packageSize));
  const [servingSizeQuantity, setServingSizeQuantity] = useState(toText(product.servingSizeQuantity));
  const [servingSizeUnit, setServingSizeUnit] = useState(knownUnit(product.servingSizeUnit));
  const [calories, setCalories] = useState(toText(product.caloriesPerServing));
  const [protein, setProtein] = useState(toText(product.proteinPerServing));
  const [carbs, setCarbs] = useState(toText(product.carbsPerServing));
  const [fat, setFat] = useState(toText(product.fatPerServing));
  const [imageFailed, setImageFailed] = useState(false);
  const [servingsPerContainer, setServingsPerContainer] = useState(toText(product.servingsPerContainer));
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [labelUsed, setLabelUsed] = useState(false);
  const nameRef = useRef(null);
  const toast = useToast();

  // A scan outlives Cancel or Escape. Set in the effect's setup for StrictMode,
  // as in IngredientRow.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // The scan control sits above the fields, so focus Name explicitly.
  useModalFocus({ open: true, containerRef: dialogRef, initialFocusRef: nameRef, onClose: onCancel });

  // Decided from the looked-up product, not from what is typed, and without
  // relying on any hasNutrition flag from the lookup.
  const noNutrition = ['caloriesPerServing', 'proteinPerServing', 'carbsPerServing', 'fatPerServing']
    .every((key) => product[key] === null || product[key] === undefined);

  const check = caloriesMismatch({ calories, protein, carbs, fat });
  const showImage = isHttpsUrl(product.imageUrl) && !imageFailed;
  const per100Unit = product.servingSizeUnit === 'ml' ? 'ml' : 'g';
  let perLine;
  if (labelUsed) perLine = 'Values are per serving.';
  // A product with no nutriments comes back as "per 100 g", which says
  // nothing true about empty fields: the no-nutrition message replaces it.
  else if (noNutrition) perLine = 'No nutrition facts in the product databases for this item.';
  else if (product.perServingSource === '100g') {
    perLine = `Values are per 100 ${per100Unit}, because the product lists no serving size.`;
  } else perLine = 'Values are per serving.';

  const handleLabelScan = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setScanning(true);
    setScanProgress(0);
    try {
      const text = await recognizeLabelText(file, {
        onProgress: (percent) => { if (mountedRef.current) setScanProgress(percent); },
      });
      // Cancelled while the scan ran: the result goes nowhere.
      if (!mountedRef.current) return;
      const parsed = parseNutritionLabel(text);
      if (!hasValidNutritionData(parsed)) {
        toast.error(LABEL_UNREADABLE_MESSAGE);
        return;
      }
      // Only the values the label gave replace what is there.
      if (parsed.servingSizeQuantity !== null) setServingSizeQuantity(String(parsed.servingSizeQuantity));
      if (parsed.servingSizeUnit) setServingSizeUnit(knownUnit(parsed.servingSizeUnit));
      if (parsed.calories !== null) setCalories(String(parsed.calories));
      if (parsed.protein !== null) setProtein(String(parsed.protein));
      if (parsed.carbs !== null) setCarbs(String(parsed.carbs));
      if (parsed.fat !== null) setFat(String(parsed.fat));
      if (parsed.servingsPerContainer !== null) setServingsPerContainer(String(parsed.servingsPerContainer));
      setLabelUsed(true);
    } catch (error) {
      if (mountedRef.current) toast.error(error.message);
    } finally {
      if (mountedRef.current) {
        setScanning(false);
        setScanProgress(0);
      }
      event.target.value = '';
    }
  };

  const handleConfirm = () => {
    onConfirm({
      ...product,
      name: parseText(name),
      brand: parseText(brand),
      packageSize: parseText(packageSize),
      servingSizeQuantity: parseNumber(servingSizeQuantity),
      servingSizeUnit,
      caloriesPerServing: parseNumber(calories),
      proteinPerServing: parseNumber(protein),
      carbsPerServing: parseNumber(carbs),
      fatPerServing: parseNumber(fat),
      servingsPerContainer: parseNumber(servingsPerContainer),
      perServingSource: labelUsed ? 'serving' : product.perServingSource,
    });
  };

  const numberInput = (key, label, value, setValue) => (
    <div className="form-group">
      <label htmlFor={fieldId(key)}>{label}</label>
      <input id={fieldId(key)} type="number" min="0" step="any" value={value}
        onChange={(e) => setValue(e.target.value)}
        onWheel={(e) => e.currentTarget.blur()} />
    </div>
  );

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div
        className="modal modal-wide product-confirm"
        role="dialog"
        aria-modal="true"
        aria-labelledby={fieldId('title')}
        ref={dialogRef}
      >
        <h3 id={fieldId('title')}>Check the product</h3>
        {showImage && (
          <img className="product-confirm-image" src={product.imageUrl} alt={toText(name) || toText(product.name)}
            onError={() => setImageFailed(true)} />
        )}
        <p className="product-confirm-meta">
          Source: {product.sourceLabel || DEFAULT_SOURCE}{labelUsed ? ' + label photo' : ''}
        </p>
        <p className="product-confirm-meta">{perLine}</p>

        <div className="product-confirm-label-scan">
          <input
            type="file"
            accept="image/*"
            capture="environment"
            id={fieldId('label')}
            className="visually-hidden"
            onChange={handleLabelScan}
            disabled={scanning}
          />
          {scanning ? (
            <span className="product-confirm-scanning" aria-live="polite">Reading label... {scanProgress}%</span>
          ) : (
            <label htmlFor={fieldId('label')} className={`btn ${noNutrition ? 'btn-primary' : 'btn-secondary'} btn-sm`}>
              Scan the nutrition label
            </label>
          )}
        </div>

        <div className="product-confirm-grid">
          <div className="form-group">
            <label htmlFor={fieldId('name')}>Name</label>
            <input id={fieldId('name')} ref={nameRef} type="text" value={name} maxLength={INGREDIENT_NAME_MAX_LENGTH}
              onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor={fieldId('brand')}>Brand</label>
            <input id={fieldId('brand')} type="text" value={brand} maxLength={INGREDIENT_BRAND_MAX_LENGTH}
              onChange={(e) => setBrand(e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor={fieldId('package')}>Package size</label>
            <input id={fieldId('package')} type="text" value={packageSize} maxLength={100}
              onChange={(e) => setPackageSize(e.target.value)} />
          </div>
          {numberInput('serving', 'Serving size', servingSizeQuantity, setServingSizeQuantity)}
          <div className="form-group">
            <label htmlFor={fieldId('unit')}>Unit</label>
            <select id={fieldId('unit')} value={servingSizeUnit} onChange={(e) => setServingSizeUnit(e.target.value)}>
              {listUnits().map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
          {numberInput('perContainer', 'Servings per container', servingsPerContainer, setServingsPerContainer)}
          {numberInput('calories', 'Calories', calories, setCalories)}
          {numberInput('protein', 'Protein (g)', protein, setProtein)}
          {numberInput('carbs', 'Carbs (g)', carbs, setCarbs)}
          {numberInput('fat', 'Fat (g)', fat, setFat)}
        </div>

        <p className="product-confirm-warning" aria-live="polite">
          {check.mismatch
            ? `Calories (${Number(calories)}) differ from protein, carbs and fat (${Math.round(check.expected)} kcal) by ${check.differencePercent}%. Check the label.`
            : ''}
        </p>

        <div className="modal-actions">
          <button type="button" className="btn btn-primary" onClick={handleConfirm}>{confirmLabel}</button>
          <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

/**
 * Shows a looked-up product so every value can be checked and edited before
 * it fills a form. Only "Use these values" calls onConfirm, with the edited
 * product (numbers as numbers, blank as null).
 *
 * Rendered into document.body: the callers sit inside a <form>, and Enter in
 * a dialog field must not submit it.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {object|null} props.product - Product from lookupBarcode
 * @param {(edited: object) => void} props.onConfirm
 * @param {() => void} props.onCancel - Also called on Escape and a backdrop click
 * @param {string} [props.confirmLabel] - Text of the confirm button
 */
function ProductConfirmDialog({ open, product, onConfirm, onCancel, confirmLabel = 'Use these values' }) {
  if (!open || !product) return null;
  return createPortal(
    <ProductConfirmBody product={product} onConfirm={onConfirm} onCancel={onCancel} confirmLabel={confirmLabel} />,
    document.body,
  );
}

export default ProductConfirmDialog;
