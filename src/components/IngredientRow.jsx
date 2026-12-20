import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { parseNutritionLabel, hasValidNutritionData, formatNutritionSummary } from '../utils/nutritionParser.js';
import { calculateIngredientTotals } from '../utils/mealCalc.js';
import { isSafeHttpUrl } from '../../lib/urlSafety.js';
import {
  INGREDIENT_NAME_MAX_LENGTH,
  INGREDIENT_NOTES_MAX_LENGTH,
  PRODUCT_URL_MAX_LENGTH,
  MEAL_MAX_BACKUP_ITEMS,
} from '../../lib/fieldLimits.js';
import { fitWithin } from '../utils/imageSize.js';
import {
  listUnits, knownUnit, isCountUnit, isValidDensity, convert, dimensionOf, MASS, VOLUME, ML_PER_CUP,
} from '../utils/units.js';
import { createPantryIngredient, getPantry, updatePantryIngredient } from '../utils/api.js';
import { MEAL_INGREDIENT_DEFAULTS, findPantryMatch, rowBackups } from '../utils/mealIngredient.js';
import { useToast } from './Toast.jsx';
import BarcodeLookup from './BarcodeLookup.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';

// tesseract.js is loaded only when a label is scanned, and its worker, cores
// and English data come from /tesseract/ on this site (copied there by
// scripts/vite-ocr-assets.js) instead of a third-party CDN. The worker runs
// from a blob URL, where relative paths do not resolve, so the paths are
// absolute, built from the page's origin when the scan runs.
const OCR_ASSET_PREFIX = '/tesseract/';

function ocrAssetPaths() {
  const base = `${window.location.origin}${OCR_ASSET_PREFIX}`;
  return { workerPath: `${base}worker.min.js`, corePath: base, langPath: base };
}

const MACRO_FIELDS = [
  ['caloriesPerServing', 'Calories', '1'],
  ['proteinPerServing', 'Protein (g)', '0.1'],
  ['carbsPerServing', 'Carbs (g)', '0.1'],
  ['fatPerServing', 'Fat (g)', '0.1'],
];

// A value shown read-only on a linked row. An item saved by an older version
// can lack any field, so a missing value shows as a dash.
const shown = (value) => (value === null || value === undefined || value === '' ? '–' : value);

const isMassOrVolume = (u) => dimensionOf(u) === MASS || dimensionOf(u) === VOLUME;
const MASS_VOLUME_UNITS = listUnits().filter(isMassOrVolume);

// A backup's label. Items saved by older versions can lack a name or brand.
function backupName(backup) {
  return typeof backup.name === 'string' && backup.name.trim() !== '' ? backup.name.trim() : 'Unnamed item';
}

function backupBrand(backup) {
  return typeof backup.brand === 'string' && backup.brand.trim() !== '' ? backup.brand.trim() : null;
}

function IngredientRow({ ingredient, index, onUpdate, onDelete, onAddBackups, defaultExpanded = false }) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const [isProcessingOCR, setIsProcessingOCR] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [macroTextInput, setMacroTextInput] = useState('');
  const [savingToPantry, setSavingToPantry] = useState(false);
  // The pantry item 'Save to pantry' found for this row, while the dialog asks.
  const [pantryMatch, setPantryMatch] = useState(null);
  // Display only: servingsUsed stays the one stored quantity.
  const [amountUnitChoice, setAmountUnitChoice] = useState(null);
  // What the user is typing into 'Amount used', with the servings and unit
  // it produced. Redrawing servings (4 decimals) back into the amount
  // (2 decimals) would rewrite the typing mid-entry, e.g. 150 g on a
  // 240 g cup became 1.01 g, so the typed text is shown while it still
  // matches the stored servings and the chosen unit.
  const [amountDraft, setAmountDraft] = useState(null);
  const toast = useToast();

  // A scan or lookup outlives a click on Delete. Set in the effect's setup,
  // not only initialised, because StrictMode runs setup, cleanup, setup in
  // development and a ref left false by the first cleanup would hide every toast.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // A row linked to an item shows the item's values read-only: the meals API
  // returns them from the item, and the item is edited on the Items page.
  // Rows without an itemId (every meal saved before items were linked, and
  // '+ Add Ingredient' rows) stay editable.
  const linked = typeof ingredient.itemId === 'string' && ingredient.itemId !== '';
  const itemMissing = linked && ingredient.itemMissing === true;
  const backups = linked ? rowBackups(ingredient) : [];
  const rowName = ingredient.name || 'this item';

  // Reorder or remove backups. backupItemIds is rebuilt from the shown list,
  // which also drops the id of a backup item that was deleted.
  const updateBackups = (change) => {
    onUpdate(ingredient.id, (prev) => {
      const next = change(rowBackups(prev));
      return { ...prev, backups: next, backupItemIds: next.map((b) => b.id) };
    });
  };

  const moveBackup = (from, to) => updateBackups((list) => {
    if (to < 0 || to >= list.length) return list;
    const next = [...list];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    return next;
  });

  const removeBackup = (id) => updateBackups((list) => list.filter((b) => b.id !== id));

  // Field ids must be unique per row, so labels bind to the right input.
  const fieldId = (name) => `ing-${ingredient.id}-${name}`;

  const handleFieldChange = (field, value) => {
    onUpdate(ingredient.id, { ...ingredient, [field]: value });
  };

  const applyNutritionFromText = (text, noDataMessage) => {
    const nutritionData = parseNutritionLabel(text);

    if (!hasValidNutritionData(nutritionData)) {
      toast.error(noDataMessage);
      return false;
    }

    // A scan takes seconds, so merge into the row as it is now, not as it was
    // when the scan started: anything typed meanwhile is kept.
    onUpdate(ingredient.id, (prev) => {
      const updated = { ...prev };
      if (nutritionData.servingSizeQuantity !== null) updated.servingSizeQuantity = nutritionData.servingSizeQuantity;
      if (nutritionData.servingSizeUnit) updated.servingSizeUnit = nutritionData.servingSizeUnit;
      if (nutritionData.servingSize !== null) updated.servingSize = nutritionData.servingSize;
      if (nutritionData.servingsPerContainer !== null) updated.servingsPerContainer = nutritionData.servingsPerContainer;
      if (nutritionData.calories !== null) updated.caloriesPerServing = nutritionData.calories;
      if (nutritionData.protein !== null) updated.proteinPerServing = nutritionData.protein;
      if (nutritionData.carbs !== null) updated.carbsPerServing = nutritionData.carbs;
      if (nutritionData.fat !== null) updated.fatPerServing = nutritionData.fat;
      // Only a label stating both a volume and a weight, such as
      // "1 cup (240g)", yields a density. Otherwise keep what is there.
      if (nutritionData.density !== null && nutritionData.density !== undefined) updated.density = nutritionData.density;
      return updated;
    });
    // The row was deleted while the scan ran: the result went nowhere.
    if (mountedRef.current) {
      toast.success(`Filled in: ${formatNutritionSummary(nutritionData).replace(/\n/g, ' · ')}. Check the values.`);
    }
    return true;
  };

  // Returns false when the row is gone, so BarcodeLookup skips its success toast.
  const applyBarcodeResult = (found) => {
    // The current row, for the same reason as above.
    onUpdate(ingredient.id, (prev) => ({
      ...prev,
      // The user just confirmed this name in the product dialog.
      name: found.name || prev.name,
      servingSizeQuantity: found.servingSizeQuantity ?? prev.servingSizeQuantity,
      servingSizeUnit: found.servingSizeUnit || prev.servingSizeUnit,
      caloriesPerServing: found.caloriesPerServing ?? prev.caloriesPerServing,
      proteinPerServing: found.proteinPerServing ?? prev.proteinPerServing,
      carbsPerServing: found.carbsPerServing ?? prev.carbsPerServing,
      fatPerServing: found.fatPerServing ?? prev.fatPerServing,
      barcode: found.barcode || prev.barcode || '',
      // `?? null` so a row saved before densities existed never gets undefined.
      density: found.density ?? prev.density ?? null,
    }));
    return mountedRef.current;
  };

  const processImage = async (file) => {
    if (!file.type.startsWith('image/')) {
      toast.error('That file is not an image.');
      return;
    }

    setIsProcessingOCR(true);
    setOcrProgress(0);

    let worker = null;

    try {
      const imageUrl = URL.createObjectURL(file);
      const canvas = document.createElement('canvas');
      try {
        const img = new Image();
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = () => reject(new Error('Failed to load image'));
          img.src = imageUrl;
        });

        // A phone photo is far larger than OCR needs, and recognizing it at
        // full size is slow and memory-hungry.
        const { width, height } = fitWithin(img.naturalWidth || img.width, img.naturalHeight || img.height);
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      } finally {
        // The URL keeps the file in memory until released, decodable or not.
        URL.revokeObjectURL(imageUrl);
      }

      const { createWorker } = await import('tesseract.js');
      worker = await createWorker('eng', 1, {
        logger: (m) => {
          if (m.status === 'recognizing text') setOcrProgress(Math.round(m.progress * 100));
        },
        ...ocrAssetPaths(),
      });

      const { data: { text } } = await worker.recognize(canvas);

      applyNutritionFromText(
        text,
        'Could not read nutrition values from that image. Try the barcode lookup, or type the values in.'
      );
    } catch (error) {
      console.error('Could not process the image:', error);
      // tesseract.js rejects with a plain string, or nothing, which has no
      // message and is not worded for a user.
      const reason = error?.message || (worker ? 'the scanner could not read it' : 'the scanner could not load');
      toast.error(`Could not process the image: ${reason}`);
    } finally {
      // A worker holds a WebAssembly instance and a thread. Terminating it
      // only on the success path leaks one per failed scan, and a few bad
      // photos in a row are exactly when that happens.
      if (worker) {
        try {
          await worker.terminate();
        } catch (terminateError) {
          console.error('Could not terminate the OCR worker:', terminateError);
        }
      }
      setIsProcessingOCR(false);
      setOcrProgress(0);
    }
  };

  const handleImageUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    await processImage(file);
    event.target.value = '';
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isProcessingOCR) return;
    const file = e.dataTransfer.files?.[0];
    if (file) await processImage(file);
  };

  const handleMacroTextParse = () => {
    const trimmed = macroTextInput.trim();
    if (!trimmed) {
      toast.error('Paste the nutrition text first.');
      return;
    }
    const ok = applyNutritionFromText(
      trimmed,
      'No nutrition values found. Include lines such as Calories, Total Fat, Total Carbohydrate and Protein.'
    );
    if (ok) setMacroTextInput('');
  };

  const handleSaveToPantry = async () => {
    if (!ingredient.name?.trim()) {
      toast.error('Give the ingredient a name before saving it to the pantry.');
      return;
    }
    setSavingToPantry(true);
    try {
      // The row may already be in the pantry: the item it was added from, or
      // one with its barcode. Updating that item keeps the pantry free of copies.
      let pantryItems;
      try {
        pantryItems = await getPantry();
      } catch (error) {
        toast.error(error.message || 'Could not save to the pantry.');
        return;
      }
      if (!mountedRef.current) return;

      const match = findPantryMatch(ingredient, pantryItems);
      if (match) {
        setPantryMatch(match);
        return;
      }

      // A meal saved by an older version can hold a unit the pantry refuses.
      const created = await createPantryIngredient({ ...ingredient, servingSizeUnit: knownUnit(ingredient.servingSizeUnit) });
      toast.success(`Saved ${ingredient.name} to your pantry.`);
      // The row becomes linked to the item it created.
      if (created?.id) onUpdate(ingredient.id, (prev) => ({ ...prev, sourceIngredientId: created.id, itemId: created.id }));
    } catch (error) {
      toast.error(error.message || 'Could not save to the pantry.');
    } finally {
      setSavingToPantry(false);
    }
  };

  // Stable, because ConfirmDialog re-runs its focus effect when onCancel changes.
  const cancelPantryUpdate = useCallback(() => setPantryMatch(null), []);

  const confirmPantryUpdate = async () => {
    const match = pantryMatch;
    if (!match) return;
    setPantryMatch(null);
    setSavingToPantry(true);
    // PUT replaces every field, so the row's values go over the item's own:
    // pantry-only fields such as brand are kept. A field missing from a row
    // saved by an older version keeps the item's value.
    const rowFields = Object.fromEntries(
      Object.keys(MEAL_INGREDIENT_DEFAULTS)
        .filter((field) => ingredient[field] !== undefined)
        .map((field) => [field, ingredient[field]])
    );
    try {
      await updatePantryIngredient(match.id, {
        ...match,
        ...rowFields,
        servingSizeUnit: knownUnit(ingredient.servingSizeUnit),
      });
      toast.success(`Updated ${ingredient.name} in your pantry.`);
      onUpdate(ingredient.id, (prev) => ({ ...prev, sourceIngredientId: match.id, itemId: match.id }));
    } catch (error) {
      toast.error(error.message || 'Could not update the pantry item.');
    } finally {
      setSavingToPantry(false);
    }
  };

  const totals = calculateIngredientTotals(ingredient);

  // Meals saved before densities existed have none, so anything that is
  // not a positive number counts as no density.
  const density = isValidDensity(ingredient.density) ? ingredient.density : null;
  const cupWeight = density !== null ? Number((density * ML_PER_CUP).toFixed(1)) : '';

  const handleCupWeightChange = (value) => {
    const grams = parseFloat(value);
    // The server rejects a density of 0 or below, so those store null.
    handleFieldChange('density', Number.isFinite(grams) && grams > 0 ? grams / ML_PER_CUP : null);
  };

  // When the label states a serving size, the amount used can be entered
  // in that unit instead of in servings. Entering 150 g is easier than
  // working out that 150 g is 2.68 servings of 56 g.
  const sizeQuantity = Number(ingredient.servingSizeQuantity) || 0;
  const unit = ingredient.servingSizeUnit || 'serving';
  const canUseAmount = sizeQuantity > 0 && !isCountUnit(unit);
  const servingsUsed = Number(ingredient.servingsUsed) || 0;
  // With a density, a weight or volume serving can be entered in any
  // weight or volume unit. Until the user picks one, follow the serving unit.
  const canChooseUnit = canUseAmount && density !== null && isMassOrVolume(unit);
  const amountUnit = canChooseUnit && MASS_VOLUME_UNITS.includes(amountUnitChoice) ? amountUnitChoice : unit;
  const servingAmount = servingsUsed * sizeQuantity;
  const draftKey = [amountUnit, unit, sizeQuantity, density, ingredient.servingsUsed ?? null].join('|');
  const draftMatches = amountDraft !== null && amountDraft.key === draftKey;
  const amountUsed = !canUseAmount ? ''
    : draftMatches ? amountDraft.text
      : ingredient.servingsUsed !== null && ingredient.servingsUsed !== undefined
        ? Number((canChooseUnit ? convert(servingAmount, unit, amountUnit, density) : servingAmount).toFixed(2))
        : '';
  const otherUnit = dimensionOf(unit) === VOLUME ? 'g' : 'ml';

  const handleAmountChange = (value) => {
    if (value === '') {
      setAmountDraft(null);
      handleFieldChange('servingsUsed', null);
      return;
    }
    const amount = parseFloat(value);
    if (!Number.isFinite(amount) || sizeQuantity <= 0) return;
    const inServingUnit = canChooseUnit ? convert(amount, amountUnit, unit, density) : amount;
    if (inServingUnit === null) return;
    const nextServings = Number((inServingUnit / sizeQuantity).toFixed(4));
    setAmountDraft({ text: value, key: [amountUnit, unit, sizeQuantity, density, nextServings].join('|') });
    handleFieldChange('servingsUsed', nextServings);
  };

  return (
    <div className="ingredient-row">
      <div className="ingredient-header">
        <button
          type="button"
          className="expand-button"
          onClick={() => setIsExpanded((v) => !v)}
          aria-expanded={isExpanded}
          aria-controls={`ing-details-${ingredient.id}`}
        >
          <span aria-hidden="true">{isExpanded ? '▼' : '▶'}</span>
          <span className="visually-hidden">
            {isExpanded ? 'Collapse' : 'Expand'} ingredient {index + 1}
          </span>
        </button>

        <span className="ingredient-number">#{index + 1}</span>

        {linked ? (
          <span className="ingredient-name-text">{ingredient.name || 'Unnamed item'}</span>
        ) : (
          <>
            <label className="visually-hidden" htmlFor={fieldId('name')}>
              Ingredient {index + 1} name
            </label>
            <input
              id={fieldId('name')}
              type="text"
              value={ingredient.name}
              onChange={(e) => handleFieldChange('name', e.target.value)}
              placeholder="Ingredient name"
              className="ingredient-name-input"
              maxLength={INGREDIENT_NAME_MAX_LENGTH}
            />
          </>
        )}

        {!isExpanded && (
          <span className="ingredient-summary">
            {totals.calories.toFixed(0)} cal · {totals.protein.toFixed(0)}g P
          </span>
        )}

        <button
          type="button"
          onClick={() => onDelete(ingredient.id)}
          className="btn btn-danger btn-sm"
        >
          Delete<span className="visually-hidden"> ingredient {index + 1}</span>
        </button>
      </div>

      {isExpanded && (
        <div className="ingredient-details" id={`ing-details-${ingredient.id}`}>
          {linked ? (
            <>
              <div className="form-group-label">
                <h4>Item values</h4>
              </div>
              <p className="field-hint item-values-note">
                {itemMissing
                  ? 'This item was deleted. The meal keeps its last saved values.'
                  : <>Values come from this item. Edit it on the <Link to="/pantry">Items page</Link>.</>}
              </p>
              <dl className="item-values">
                <dt>Name</dt>
                <dd>{shown(ingredient.name)}</dd>
                {typeof ingredient.brand === 'string' && ingredient.brand.trim() !== '' && (
                  <>
                    <dt>Brand</dt>
                    <dd>{ingredient.brand}</dd>
                  </>
                )}
                <dt>Serving size</dt>
                <dd>{sizeQuantity > 0 ? `${ingredient.servingSizeQuantity} ${unit}` : '–'}</dd>
                <dt>Servings per container</dt>
                <dd>{shown(ingredient.servingsPerContainer)}</dd>
                {MACRO_FIELDS.map(([field, label]) => (
                  <React.Fragment key={field}>
                    <dt>{label}, per serving</dt>
                    <dd>{shown(ingredient[field])}</dd>
                  </React.Fragment>
                ))}
                <dt>Price per container</dt>
                <dd>
                  {typeof ingredient.price === 'number' && Number.isFinite(ingredient.price)
                    ? `$${ingredient.price.toFixed(2)}`
                    : '–'}
                </dd>
                {isSafeHttpUrl(ingredient.productUrl) && (
                  <>
                    <dt>Product</dt>
                    <dd>
                      <a href={ingredient.productUrl} target="_blank" rel="noopener noreferrer" className="product-link">
                        Open<span className="visually-hidden"> {ingredient.name} product page</span>
                      </a>
                    </dd>
                  </>
                )}
                {density !== null && (
                  <>
                    <dt>Weight of 1 cup (g)</dt>
                    <dd>{cupWeight}</dd>
                  </>
                )}
              </dl>

              <div className="form-group-label">
                <h4>Backup items</h4>
              </div>
              <p className="field-hint">
                Bought instead, in this order, when this item is not available. The meal&apos;s macros and cost use the item above.
              </p>
              {backups.length === 0 ? (
                <p className="field-hint">No backup items yet.</p>
              ) : (
                <ol className="backup-list">
                  {backups.map((backup, i) => {
                    const name = backupName(backup);
                    const brand = backupBrand(backup);
                    return (
                      <li key={backup.id}>
                        <span className="backup-name">
                          {name}
                          {brand && <span className="picker-brand"> · {brand}</span>}
                        </span>
                        <span className="backup-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => moveBackup(i, i - 1)}
                            disabled={i === 0}
                          >
                            Move up<span className="visually-hidden"> {name}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => moveBackup(i, i + 1)}
                            disabled={i === backups.length - 1}
                          >
                            Move down<span className="visually-hidden"> {name}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => removeBackup(backup.id)}
                          >
                            Remove<span className="visually-hidden"> {name}</span>
                          </button>
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onAddBackups?.(ingredient.id)}
                disabled={backups.length >= MEAL_MAX_BACKUP_ITEMS}
              >
                Add backup<span className="visually-hidden"> for {rowName}</span>
              </button>
              {backups.length >= MEAL_MAX_BACKUP_ITEMS && (
                <p className="field-hint">At most {MEAL_MAX_BACKUP_ITEMS} backup items.</p>
              )}
            </>
          ) : (
          <>
          <div className="nutrition-label-upload">
            <div className="form-group-label">
              <h4>Fill in the nutrition facts</h4>
              <span className="label-subtitle">Barcode is the most accurate. OCR is the least.</span>
            </div>

            <BarcodeLookup onFound={applyBarcodeResult} disabled={isProcessingOCR} />

            <div
              className={`upload-section ${isDragging ? 'dragging' : ''} ${isProcessingOCR ? 'processing' : ''}`}
              onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); if (!isProcessingOCR) setIsDragging(true); }}
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setIsDragging(false); }}
              onDrop={handleDrop}
            >
              <input
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                disabled={isProcessingOCR}
                id={fieldId('upload')}
                className="visually-hidden"
              />
              <div className="upload-content">
                {isProcessingOCR ? (
                  <div className="processing-indicator">
                    <div className="spinner" />
                    <span>Reading label... {ocrProgress}%</span>
                  </div>
                ) : isDragging ? (
                  <div className="drag-indicator">
                    <span className="drag-icon" aria-hidden="true">📂</span>
                    <span>Drop the image here</span>
                  </div>
                ) : (
                  <>
                    <span className="upload-icon" aria-hidden="true">📷</span>
                    <label htmlFor={fieldId('upload')} className="btn btn-secondary btn-upload">
                      Scan a label photo
                    </label>
                    <span className="drag-text">or drag an image here</span>
                  </>
                )}
              </div>
            </div>

            <div className="form-row form-row-1">
              <div className="form-group">
                <label htmlFor={fieldId('paste')}>Or paste the nutrition text</label>
                <textarea
                  id={fieldId('paste')}
                  value={macroTextInput}
                  onChange={(e) => setMacroTextInput(e.target.value)}
                  placeholder="Serving size 1 cup (240g), Calories 150, Total Fat 8g, Total Carbohydrate 30g, Protein 9g"
                  rows="3"
                  disabled={isProcessingOCR}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm macro-text-parse-button"
                  onClick={handleMacroTextParse}
                  disabled={isProcessingOCR}
                >
                  Parse text
                </button>
              </div>
            </div>
          </div>

          <div className="form-group-label">
            <h4>Nutrition facts, per serving</h4>
            <span className="label-subtitle">Copy these from the label as printed</span>
          </div>

          <div className="form-row form-row-3">
            <div className="form-group">
              <label htmlFor={fieldId('sizeQty')}>Serving size</label>
              <input
                id={fieldId('sizeQty')}
                type="number" min="0" step="any"
                value={ingredient.servingSizeQuantity ?? ''}
                onChange={(e) => handleFieldChange('servingSizeQuantity', e.target.value ? parseFloat(e.target.value) : null)}
                onWheel={(e) => e.currentTarget.blur()}
                placeholder="e.g. 56"
              />
            </div>

            <div className="form-group">
              <label htmlFor={fieldId('sizeUnit')}>Unit</label>
              <select
                id={fieldId('sizeUnit')}
                value={unit}
                onChange={(e) => handleFieldChange('servingSizeUnit', e.target.value)}
              >
                {listUnits().map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>

            <div className="form-group">
              <label htmlFor={fieldId('perContainer')}>Servings per container</label>
              <input
                id={fieldId('perContainer')}
                type="number" min="0" step="any"
                value={ingredient.servingsPerContainer ?? ''}
                onChange={(e) => handleFieldChange('servingsPerContainer', e.target.value ? parseFloat(e.target.value) : null)}
                onWheel={(e) => e.currentTarget.blur()}
                placeholder="e.g. 2.5"
              />
            </div>
          </div>

          <div className="form-row form-row-1">
            <div className="form-group">
              <label htmlFor={fieldId('cupWeight')}>Weight of 1 cup (g)</label>
              <input
                id={fieldId('cupWeight')}
                type="number" min="0" step="any"
                value={cupWeight}
                onChange={(e) => handleCupWeightChange(e.target.value)}
                onWheel={(e) => e.currentTarget.blur()}
                placeholder="e.g. 240"
              />
            </div>
          </div>

          <div className="form-row form-row-4">
            {MACRO_FIELDS.map(([field, label, step]) => (
              <div className="form-group" key={field}>
                <label htmlFor={fieldId(field)}>{label}</label>
                <input
                  id={fieldId(field)}
                  type="number" min="0" step="any"
                  value={ingredient[field] ?? ''}
                  onChange={(e) => handleFieldChange(field, e.target.value ? parseFloat(e.target.value) : null)}
                  onWheel={(e) => e.currentTarget.blur()}
                />
              </div>
            ))}
          </div>

          </>
          )}

          <div className="form-group-label">
            <h4>How much this recipe uses</h4>
          </div>

          <div className="form-row form-row-2">
            {canUseAmount && (
              <div className="form-group">
                <label htmlFor={fieldId('amount')}>
                  {canChooseUnit ? 'Amount used' : `Amount used (${unit})`}
                </label>
                <input
                  id={fieldId('amount')}
                  type="number" min="0" step="any"
                  value={amountUsed}
                  onChange={(e) => handleAmountChange(e.target.value)}
                  onWheel={(e) => e.currentTarget.blur()}
                  placeholder={`e.g. 150`}
                />
                <span className="field-hint">Enter grams or servings. Each updates the other.</span>
              </div>
            )}

            {canChooseUnit && (
              <div className="form-group">
                <label htmlFor={fieldId('amountUnit')}>Amount unit</label>
                <select
                  id={fieldId('amountUnit')}
                  value={amountUnit}
                  onChange={(e) => setAmountUnitChoice(e.target.value)}
                >
                  {MASS_VOLUME_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
            )}

            <div className="form-group">
              <label htmlFor={fieldId('servingsUsed')}>Servings used</label>
              <input
                id={fieldId('servingsUsed')}
                type="number" min="0" step="any"
                value={ingredient.servingsUsed ?? ''}
                onChange={(e) => handleFieldChange('servingsUsed', e.target.value ? parseFloat(e.target.value) : null)}
                onWheel={(e) => e.currentTarget.blur()}
                placeholder="e.g. 2.5"
              />
              {canUseAmount && servingsUsed > 0 && (
                <span className="field-hint">
                  = {servingAmount.toFixed(1)} {unit}
                  {canChooseUnit && (
                    ` ≈ ${convert(servingAmount, unit, otherUnit, density).toFixed(1)} ${otherUnit} (converted using density)`
                  )}
                </span>
              )}
            </div>
          </div>

          {!linked && (
          <div className="form-row form-row-2">
            <div className="form-group">
              <label htmlFor={fieldId('price')}>Price per container</label>
              <input
                id={fieldId('price')}
                type="number" min="0" step="0.01"
                value={ingredient.price ?? ''}
                onChange={(e) => handleFieldChange('price', e.target.value ? parseFloat(e.target.value) : null)}
                onWheel={(e) => e.currentTarget.blur()}
                placeholder="0.00"
              />
            </div>

            <div className="form-group">
              <label htmlFor={fieldId('productUrl')}>Product URL</label>
              <input
                id={fieldId('productUrl')}
                type="url"
                value={ingredient.productUrl || ''}
                onChange={(e) => handleFieldChange('productUrl', e.target.value)}
                placeholder="https://..."
                maxLength={PRODUCT_URL_MAX_LENGTH}
              />
              {ingredient.productUrl && ingredient.productUrl.trim() && !isSafeHttpUrl(ingredient.productUrl.trim()) && (
                <span className="field-hint field-hint-error">Use a full http:// or https:// address.</span>
              )}
            </div>
          </div>
          )}

          <div className="form-row form-row-1">
            <div className="form-group">
              <label htmlFor={fieldId('notes')}>Notes</label>
              <input
                id={fieldId('notes')}
                type="text"
                value={ingredient.notes || ''}
                onChange={(e) => handleFieldChange('notes', e.target.value)}
                maxLength={INGREDIENT_NOTES_MAX_LENGTH}
              />
            </div>
          </div>

          <div className="ingredient-totals">
            <strong>This ingredient contributes:</strong>
            <span>{totals.calories.toFixed(1)} cal</span>
            <span>{totals.protein.toFixed(1)}g protein</span>
            <span>{totals.carbs.toFixed(1)}g carbs</span>
            <span>{totals.fat.toFixed(1)}g fat</span>
            {!linked && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleSaveToPantry}
                disabled={savingToPantry}
              >
                {savingToPantry ? 'Saving...' : 'Save to items'}
              </button>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pantryMatch !== null}
        title="Update pantry item"
        message={`Update "${pantryMatch?.name ?? ''}" in your pantry with this row's values?`}
        confirmLabel="Update"
        cancelLabel="Cancel"
        tone="primary"
        onConfirm={confirmPantryUpdate}
        onCancel={cancelPantryUpdate}
      />
    </div>
  );
}

export default IngredientRow;
