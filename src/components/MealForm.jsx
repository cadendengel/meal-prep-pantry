import React, { useMemo, useState } from 'react';
import IngredientRow from './IngredientRow.jsx';
import MacroTotals from './MacroTotals.jsx';
import IngredientPicker from './IngredientPicker.jsx';
import { useToast } from './Toast.jsx';
import { calculateMealServingSize } from '../utils/mealCalc.js';
import { formatQuantity } from '../utils/units.js';
import { reportInvalidField } from '../utils/formValidation.js';
import { blankIngredient, fromPantry, rowBackups } from '../utils/mealIngredient.js';
import {
  MEAL_NAME_MAX_LENGTH,
  MEAL_NOTES_MAX_LENGTH,
  MEAL_MAX_INGREDIENTS,
  MEAL_MAX_BACKUP_ITEMS,
} from '../../lib/fieldLimits.js';

function MealForm({ meal, onSave, onCancel, saving = false, onDirtyChange, targets }) {
  const [formData, setFormData] = useState(meal);
  const [pickerOpen, setPickerOpen] = useState(false);
  // The row whose backups are being chosen, or null.
  const [backupTargetId, setBackupTargetId] = useState(null);
  const [scaleTo, setScaleTo] = useState('');
  // Rows added in this session start open, so a new ingredient is ready
  // to type into rather than needing a click first.
  const [autoExpandIds, setAutoExpandIds] = useState(() => new Set());
  const toast = useToast();

  const update = (updater) => {
    // The updater must stay pure: React may run it while rendering, and a
    // parent setState inside it logs "Cannot update a component while
    // rendering a different component".
    setFormData((prev) => (typeof updater === 'function' ? updater(prev) : updater));
    onDirtyChange?.(true);
  };

  const handleFieldChange = (field, value) => update((prev) => ({ ...prev, [field]: value }));

  const atIngredientLimit = formData.ingredients.length >= MEAL_MAX_INGREDIENTS;

  const handleAddIngredient = () => {
    const created = blankIngredient();
    setAutoExpandIds((s) => new Set(s).add(created.id));
    update((prev) => ({ ...prev, ingredients: [...prev.ingredients, created] }));
  };

  const handleAddFromPantry = (items) => {
    // Checked here, not inside the updater, which must stay pure.
    if (formData.ingredients.length + items.length > MEAL_MAX_INGREDIENTS) {
      toast.error(`A meal can have at most ${MEAL_MAX_INGREDIENTS} ingredients. Remove some before adding more.`);
      return;
    }
    const created = items.map(fromPantry);
    setAutoExpandIds((s) => {
      const next = new Set(s);
      created.forEach((c) => next.add(c.id));
      return next;
    });
    update((prev) => ({ ...prev, ingredients: [...prev.ingredients, ...created] }));
    toast.success(`Added ${created.length} item${created.length === 1 ? '' : 's'}. Set how much each recipe uses.`);
  };

  // `updated` is the new row, or a function of the current row. A scan or
  // lookup finishes long after it started, so it passes a function. If the
  // row was deleted meanwhile, nothing matches and the result is dropped.
  const handleUpdateIngredient = (id, updated) => {
    update((prev) => ({
      ...prev,
      ingredients: prev.ingredients.map((ing) => {
        if (ing.id !== id) return ing;
        return typeof updated === 'function' ? updated(ing) : updated;
      }),
    }));
  };

  const backupTarget = backupTargetId
    ? formData.ingredients.find((ing) => ing.id === backupTargetId) || null
    : null;

  const handleAddBackups = (items) => {
    if (!backupTarget) return;
    // Checked here, not inside the updater, which must stay pure.
    if (rowBackups(backupTarget).length + items.length > MEAL_MAX_BACKUP_ITEMS) {
      toast.error(`A row can have at most ${MEAL_MAX_BACKUP_ITEMS} backup items. Remove some before adding more.`);
      return;
    }
    handleUpdateIngredient(backupTarget.id, (prev) => {
      const current = rowBackups(prev);
      const seen = new Set([prev.itemId, ...current.map((b) => b.id)]);
      const added = [];
      for (const item of items) {
        if (!item || typeof item.id !== 'string' || seen.has(item.id)) continue;
        seen.add(item.id);
        added.push(item);
      }
      const next = [...current, ...added];
      return { ...prev, backups: next, backupItemIds: next.map((b) => b.id) };
    });
  };

  const handleDeleteIngredient = (id) => {
    update((prev) => ({ ...prev, ingredients: prev.ingredients.filter((ing) => ing.id !== id) }));
  };

  /**
   * Scale every ingredient so the meal yields a different number of servings.
   */
  const handleScale = () => {
    const target = parseFloat(scaleTo);
    const current = Number(formData.servingsPerMeal) || 0;

    if (!Number.isFinite(target) || target <= 0) {
      toast.error('Enter how many servings you want.');
      return;
    }
    if (current <= 0) {
      toast.error('Set the current servings per meal first.');
      return;
    }
    if (target === current) {
      toast.error('That is already the current number of servings.');
      return;
    }

    const factor = target / current;
    update((prev) => ({
      ...prev,
      servingsPerMeal: target,
      ingredients: prev.ingredients.map((ing) => ({
        ...ing,
        servingsUsed: ing.servingsUsed === null || ing.servingsUsed === undefined
          ? ing.servingsUsed
          : Number((Number(ing.servingsUsed) * factor).toFixed(4)),
      })),
    }));
    setScaleTo('');
    toast.success(`Scaled from ${current} to ${target} servings. Macros per serving stay the same.`);
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    onSave(formData);
  };

  const servingSizeCalc = useMemo(
    () => calculateMealServingSize(formData.ingredients, formData.servingsPerMeal),
    [formData.ingredients, formData.servingsPerMeal]
  );

  return (
    <>
    <form onSubmit={handleSubmit} onInvalidCapture={reportInvalidField(toast)} className="meal-form">
      <div className="form-section">
        <h3>Meal Details</h3>

        <div className="form-row">
          <div className="form-group">
            <label htmlFor="meal-name">Meal Name <span className="required">*</span></label>
            <input
              id="meal-name"
              type="text"
              value={formData.name}
              onChange={(e) => handleFieldChange('name', e.target.value)}
              placeholder="e.g., Chicken & Rice Bowl"
              maxLength={MEAL_NAME_MAX_LENGTH}
              required
            />
          </div>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label htmlFor="meal-notes">Notes (optional)</label>
            <textarea
              id="meal-notes"
              value={formData.notes}
              onChange={(e) => handleFieldChange('notes', e.target.value)}
              placeholder="Any additional notes about this meal..."
              maxLength={MEAL_NOTES_MAX_LENGTH}
              rows="3"
            />
          </div>
        </div>

        <div className="form-row form-row-2">
          <div className="form-group">
            <label htmlFor="servings-per-meal">Servings Per Meal <span className="required">*</span></label>
            <input
              id="servings-per-meal"
              type="number"
              value={formData.servingsPerMeal ?? ''}
              onChange={(e) => handleFieldChange('servingsPerMeal', e.target.value ? parseFloat(e.target.value) : null)}
              onWheel={(e) => e.currentTarget.blur()}
              min="0.1"
              step="any"
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="scale-to">Scale recipe to</label>
            <div className="scale-row">
              <input
                id="scale-to"
                type="number"
                min="0.1"
                step="any"
                value={scaleTo}
                onChange={(e) => setScaleTo(e.target.value)}
                onWheel={(e) => e.currentTarget.blur()}
                placeholder="servings"
              />
              <button type="button" className="btn btn-secondary" onClick={handleScale}>
                Scale
              </button>
            </div>
            <span className="field-hint">Multiplies every ingredient. Per-serving macros do not change.</span>
          </div>
        </div>

        {servingSizeCalc && (
          <div className="meal-size-calculation">
            <strong>Per Serving:</strong>
            <div className="serving-breakdown">
              {Object.entries(servingSizeCalc.perServing).map(([unit, amount]) => (
                <span key={unit}>{formatQuantity(amount, unit)}</span>
              ))}
            </div>
            {servingSizeCalc.usesDensity && (
              <span className="field-hint">converted using density</span>
            )}
            {servingSizeCalc.hasMultipleUnits && (
              <span className="field-hint">
                This meal mixes units that cannot convert into each other, so each is shown separately.
              </span>
            )}
          </div>
        )}
      </div>

      <div className="form-section">
        <div className="section-header">
          <h3>Ingredients ({formData.ingredients.length})</h3>
          <div className="section-actions">
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="btn btn-secondary"
              disabled={atIngredientLimit}
            >
              Add items
            </button>
            <button
              type="button"
              onClick={handleAddIngredient}
              className="btn btn-secondary"
              disabled={atIngredientLimit}
            >
              + Add Ingredient
            </button>
          </div>
        </div>
        {atIngredientLimit && (
          <p className="field-hint">A meal can have at most {MEAL_MAX_INGREDIENTS} ingredients.</p>
        )}

        {formData.ingredients.length === 0 ? (
          <p className="empty-state">
            No ingredients yet. Add your items, or create a new ingredient.
          </p>
        ) : (
          <div className="ingredients-list">
            {formData.ingredients.map((ingredient, index) => (
              <IngredientRow
                key={ingredient.id}
                ingredient={ingredient}
                index={index}
                onUpdate={handleUpdateIngredient}
                onDelete={handleDeleteIngredient}
                onAddBackups={setBackupTargetId}
                defaultExpanded={autoExpandIds.has(ingredient.id)}
              />
            ))}
          </div>
        )}
      </div>

      <MacroTotals meal={formData} targets={targets} />

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving...' : 'Save Meal'}
        </button>
        <button type="button" onClick={onCancel} className="btn btn-secondary" disabled={saving}>
          Cancel
        </button>
      </div>

    </form>

    {/* Outside the form on purpose: Enter in its inputs must not submit the meal. */}
    <IngredientPicker
      open={pickerOpen}
      onAdd={handleAddFromPantry}
      onClose={() => setPickerOpen(false)}
    />
    {/* One instance per row, mounted only while open, so each opening starts
        with nothing checked. Also outside the form. */}
    {backupTarget && (
      <IngredientPicker
        key={backupTarget.id}
        open
        title={`Add backup items for ${backupTarget.name || 'this item'}`}
        actionLabel="as backups"
        excludeIds={[backupTarget.itemId, ...rowBackups(backupTarget).map((b) => b.id)]}
        keepPickOrder
        onAdd={handleAddBackups}
        onClose={() => setBackupTargetId(null)}
      />
    )}
    </>
  );
}

export default MealForm;
