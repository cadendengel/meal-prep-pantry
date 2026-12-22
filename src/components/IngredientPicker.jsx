import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useModalFocus } from '../hooks/useModalFocus.js';
import { getPantry } from '../utils/api.js';
import { useToast } from './Toast.jsx';

/**
 * Choose items and add them to a meal.
 *
 * Each chosen item becomes a row linked to it (fromPantry sets itemId), so
 * a later edit to the item reaches the meal.
 *
 * The meal form also uses it to choose backup items for one row: excludeIds
 * hides items (the row's primary and current backups), and keepPickOrder
 * returns the chosen items in the order they were checked instead of the
 * list's order. title and actionLabel name the dialog and its button.
 */
function IngredientPicker({
  open,
  onAdd,
  onClose,
  title = 'Add items',
  actionLabel = 'to meal',
  excludeIds = [],
  keepPickOrder = false,
}) {
  const [pantry, setPantry] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  // Retry bumps this to fetch the list again.
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const toast = useToast();
  const modalRef = useRef(null);
  const searchRef = useRef(null);

  // Escape does what Cancel does. Focus starts in the search box and goes
  // back to the opener on close, so the search box must not use autoFocus.
  useModalFocus({ open, containerRef: modalRef, initialFocusRef: searchRef, onClose });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // Errors stay until dismissed, so Retry and close take this one down.
    let errorToast;

    (async () => {
      setLoading(true);
      try {
        const rows = await getPantry();
        if (!cancelled) {
          setPantry(rows);
          setLoadFailed(false);
        }
      } catch (error) {
        if (!cancelled) {
          setLoadFailed(true);
          errorToast = toast.error(error.message || 'Could not load your items.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      toast.dismiss(errorToast);
    };
  }, [open, attempt, toast]);

  const excludeKey = excludeIds.join('|');
  const available = useMemo(() => {
    if (excludeKey === '') return pantry;
    const excluded = new Set(excludeKey.split('|'));
    return pantry.filter((item) => !excluded.has(item.id));
  }, [pantry, excludeKey]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return available;
    return available.filter((item) =>
      item.name.toLowerCase().includes(term) || (item.brand || '').toLowerCase().includes(term)
    );
  }, [available, search]);

  if (!open) return null;

  const toggle = (id) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const retry = () => {
    // The Retry button is about to go, and focus must stay in the dialog.
    searchRef.current?.focus();
    setAttempt((n) => n + 1);
  };

  const handleAdd = () => {
    // A Set keeps insertion order, so [...selected] is the order of checking.
    const byId = new Map(available.map((item) => [item.id, item]));
    const chosen = keepPickOrder
      ? [...selected].map((id) => byId.get(id)).filter(Boolean)
      : available.filter((item) => selected.has(item.id));
    if (chosen.length === 0) {
      toast.error('Select at least one item.');
      return;
    }
    onAdd(chosen);
    setSelected(new Set());
    setSearch('');
    onClose();
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className={`modal modal-wide${loadFailed ? ' modal-load-failed' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="picker-title"
        ref={modalRef}
      >
        <h3 id="picker-title">{title}</h3>

        <div className="form-group">
          <label htmlFor="pantry-search">Search</label>
          <input
            id="pantry-search"
            ref={searchRef}
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or brand"
          />
        </div>

        {loading ? (
          <div className="loading">Loading items...</div>
        ) : loadFailed ? (
          <div>
            <div className="error-message">Could not load your items.</div>
            <button type="button" className="btn btn-primary" onClick={retry}>
              Retry
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <p className="empty-state">
            {pantry.length === 0
              ? 'You have no items yet. Save one from the Items page first.'
              : available.length === 0
                ? 'No other items to choose.'
                : 'No item matches that search.'}
          </p>
        ) : (
          <ul className="picker-list">
            {filtered.map((item) => (
              <li key={item.id}>
                <label className="picker-item">
                  <input
                    type="checkbox"
                    checked={selected.has(item.id)}
                    onChange={() => toggle(item.id)}
                  />
                  <span className="picker-name">
                    {item.name}
                    {item.brand && <span className="picker-brand"> · {item.brand}</span>}
                  </span>
                  <span className="picker-macros">
                    {item.caloriesPerServing ?? '–'} cal · {item.proteinPerServing ?? '–'}g P
                    {item.servingSizeQuantity ? ` · per ${item.servingSizeQuantity} ${item.servingSizeUnit}` : ''}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}

        <div className="modal-actions">
          <button type="button" className="btn btn-primary" onClick={handleAdd}
            disabled={loadFailed || selected.size === 0}>
            Add {selected.size > 0 ? `${selected.size} ` : ''}{actionLabel}
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

export default IngredientPicker;
