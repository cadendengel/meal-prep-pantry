import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import AppNav from '../components/AppNav.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { getPantryIngredient, getMeals } from '../utils/api.js';
import { displayServings, displayText } from '../utils/mealCalc.js';
import { cupWeightFromDensity } from '../utils/units.js';
import { itemUses, usedInLabel, mealName } from '../utils/itemUses.js';
import { itemStore } from '../utils/nutritionParser.js';
import { isSafeHttpUrl } from '../../lib/urlSafety.js';
import { useItemDelete } from '../hooks/useItemDelete.js';

const NONE = '–';

/** A stored value as text, or '–' when it is missing, null or not renderable. */
function show(value) {
  return displayServings(value) ?? NONE;
}

function servingSize(item) {
  const quantity = displayServings(item.servingSizeQuantity);
  if (quantity === null) return NONE;
  const unit = displayText(item.servingSizeUnit);
  return unit ? `${quantity} ${unit}` : String(quantity);
}

function price(value) {
  if (displayServings(value) === null) return NONE;
  const amount = Number(value);
  return Number.isFinite(amount) ? `$${amount.toFixed(2)}` : NONE;
}

function cupWeight(density) {
  const grams = cupWeightFromDensity(density);
  return grams ? `1 cup ≈ ${grams} g` : NONE;
}

/**
 * Read-only page for one saved item, with the meals that use it.
 */
function ItemView({ user, onLogout }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [item, setItem] = useState(null);
  const [meals, setMeals] = useState(null);
  const [mealsFailed, setMealsFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const [itemResult, mealsResult] = await Promise.allSettled([getPantryIngredient(id), getMeals()]);
      if (cancelled) return;
      setItem(itemResult.status === 'fulfilled' && itemResult.value ? itemResult.value : null);
      setMeals(mealsResult.status === 'fulfilled' ? mealsResult.value : null);
      setMealsFailed(mealsResult.status !== 'fulfilled');
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [id]);

  const { requestDelete, dialogProps } = useItemDelete({ onDeleted: () => navigate('/items') });

  if (loading) return <div className="loading">Loading...</div>;

  if (!item) {
    return (
      <div className="page-container">
        <AppNav user={user} onLogout={onLogout} />
        <main className="main-content">
          <h2>Item not found</h2>
          <p><Link to="/items">Back to items</Link></p>
        </main>
      </div>
    );
  }

  const uses = itemUses(meals, item.id);
  const name = displayText(item.name) ?? 'Untitled item';

  const rows = [
    ['Name', name],
    ['Brand', show(item.brand)],
    ['Barcode', show(item.barcode)],
    ['Serving size', servingSize(item)],
    ['Servings per container', show(item.servingsPerContainer)],
    ['Calories', show(item.caloriesPerServing)],
    ['Protein (g)', show(item.proteinPerServing)],
    ['Carbs (g)', show(item.carbsPerServing)],
    ['Fat (g)', show(item.fatPerServing)],
    ['Price per container', price(item.price)],
    ['Product URL', isSafeHttpUrl(item.productUrl) ? (
      <a href={item.productUrl} target="_blank" rel="noopener noreferrer">{item.productUrl}</a>
    ) : NONE],
    ['Store', show(itemStore(item))],
    ['Weight of 1 cup', cupWeight(item.density)],
    ['Notes', show(item.notes)],
  ];

  return (
    <div className="page-container">
      <AppNav user={user} onLogout={onLogout} />

      <main className="main-content">
        <div className="meal-view-header">
          <div className="item-view-title">
            <h2>{name}</h2>
            <Link to="/items">Back to items</Link>
          </div>
          <div className="meal-view-actions">
            <button
              onClick={() => navigate(`/items?edit=${encodeURIComponent(item.id)}`)}
              className="btn btn-primary"
            >
              Edit
            </button>
            <button onClick={() => requestDelete({ ...item, name })} className="btn btn-danger">
              Delete
            </button>
          </div>
        </div>

        <dl className="item-details">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        <section className="item-uses" aria-labelledby="item-uses-title">
          {mealsFailed ? (
            <p id="item-uses-title" className="error-message">Could not load the meals that use this item.</p>
          ) : uses.length === 0 ? (
            <p id="item-uses-title">Not used in any meal yet.</p>
          ) : (
            <>
              <h3 id="item-uses-title">{usedInLabel(uses.length)}</h3>
              <ul>
                {uses.map((use) => (
                  <li key={use.id}>
                    <Link to={`/meal/${encodeURIComponent(use.id)}`}>{mealName(use.name)}</Link>
                    {use.role === 'backup' && ' (backup)'}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </main>

      <ConfirmDialog {...dialogProps} />
    </div>
  );
}

export default ItemView;
