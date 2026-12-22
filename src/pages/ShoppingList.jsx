import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AppNav from '../components/AppNav.jsx';
import StoreSearchLinks from '../components/StoreSearchLinks.jsx';
import { useToast } from '../components/Toast.jsx';
import { getMeals } from '../utils/api.js';
import { buildList } from '../utils/shoppingList.js';
import { downloadText, datedFilename } from '../utils/exportData.js';
import { storeIdFromUrl } from '../utils/storeSearch.js';

function ShoppingList({ user, onLogout }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [meals, setMeals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [checked, setChecked] = useState(() => new Set());
  // Line key -> backup id, for this visit only: never saved.
  const [swaps, setSwaps] = useState({});

  // False once the user has left the page, for load() to read after its wait.
  const mounted = useRef(false);
  // The load error toast on screen, by id. Errors stay until dismissed, so
  // without this each failed try would add one, and on a phone they cover Retry.
  const loadToast = useRef(null);

  const load = async () => {
    try {
      setLoading(true);
      const loaded = await getMeals();
      if (!mounted.current) return;
      setMeals(loaded);
      setLoadFailed(false);
      toast.dismiss(loadToast.current);
    } catch (error) {
      if (!mounted.current) return;
      setLoadFailed(true);
      toast.dismiss(loadToast.current);
      loadToast.current = toast.error(error.message || 'Could not load your meals.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    mounted.current = true;
    load();
    return () => {
      mounted.current = false;
      toast.dismiss(loadToast.current);
    };
  }, []);

  const groups = useMemo(() => buildList(meals, selectedIds, swaps), [meals, selectedIds, swaps]);
  const grandTotal = groups.reduce((sum, g) => sum + g.cost, 0);
  const itemCount = groups.reduce((sum, g) => sum + g.rows.length, 0);

  const toggleMeal = (id) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleChecked = (key) => {
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const chooseBackup = (key, backupId) => {
    setSwaps((current) => {
      const next = { ...current };
      if (backupId) next[key] = backupId;
      else delete next[key];
      return next;
    });
  };

  const handleExport = () => {
    if (itemCount === 0) {
      toast.error('Select at least one meal first.');
      return;
    }
    const lines = [];
    for (const group of groups) {
      lines.push(`## ${group.store}`);
      for (const row of group.rows) {
        const note = row.convertedWithDensity ? ' (converted using density)' : '';
        lines.push(`- ${row.name}${row.swappedFrom ? ` (swapped from ${row.swappedFrom})` : ''}${row.totals ? ` — ${row.totals}${note}` : ''}${row.cost > 0 ? ` ($${row.cost.toFixed(2)})` : ''}`);
      }
      lines.push('');
    }
    lines.push(`Estimated total: $${grandTotal.toFixed(2)}`);
    downloadText(datedFilename('shopping-list', 'txt'), lines.join('\n'), 'text/plain');
    toast.success('Shopping list downloaded.');
  };

  return (
    <div className="page-container">
      <AppNav user={user} onLogout={onLogout} />

      <main className="main-content">
        <div className="dashboard-header">
          <h2>Shopping List</h2>
          <button onClick={() => navigate('/dashboard')} className="btn btn-secondary">Back to Meals</button>
        </div>

        <p className="page-intro">
          Choose the meals you plan to cook. Matching ingredients combine, and the list groups by store.
        </p>

        {loading ? (
          <div className="loading">Loading meals...</div>
        ) : loadFailed ? (
          <div className="form-section list-load-error">
            <div className="error-message">Could not load your meals.</div>
            <button type="button" className="btn btn-primary" onClick={load}>
              Retry
            </button>
          </div>
        ) : meals.length === 0 ? (
          <p className="empty-state">No meals yet. Create one first.</p>
        ) : (
          <>
            <fieldset className="form-section">
              <legend><h3>Meals ({selectedIds.size} selected)</h3></legend>
              <ul className="picker-list">
                {meals.map((meal) => (
                  <li key={meal.id}>
                    <label className="picker-item">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(meal.id)}
                        onChange={() => toggleMeal(meal.id)}
                      />
                      <span className="picker-name">{meal.name}</span>
                      <span className="picker-macros">
                        {meal.ingredients?.length || 0} ingredient{(meal.ingredients?.length || 0) === 1 ? '' : 's'}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>

            {selectedIds.size === 0 ? (
              <p className="empty-state">Select a meal above to build the list.</p>
            ) : (
              <>
                <div className="dashboard-header">
                  <h3>{itemCount} item{itemCount === 1 ? '' : 's'}</h3>
                  <button type="button" className="btn btn-secondary" onClick={handleExport}>
                    Download list
                  </button>
                </div>

                {groups.map((group, groupIndex) => (
                  <section className="form-section" key={group.store}>
                    <div className="section-header">
                      <h3>{group.store}</h3>
                      {group.cost > 0 && <span className="store-cost">${group.cost.toFixed(2)}</span>}
                    </div>
                    <ul className="shopping-items">
                      {group.rows.map((row, rowIndex) => (
                        <li key={row.key} className={checked.has(row.key) ? 'shopping-item checked' : 'shopping-item'}>
                          <label className="picker-item">
                            <input
                              type="checkbox"
                              checked={checked.has(row.key)}
                              onChange={() => toggleChecked(row.key)}
                            />
                            <span className="picker-name">
                              {row.name}
                              {row.swappedFrom && (
                                <span className="swap-note"> · swapped from {row.swappedFrom}</span>
                              )}
                              {row.totals && <span className="shopping-qty"> — {row.totals}</span>}
                              {row.totals && row.convertedWithDensity && (
                                <span className="density-note"> · converted using density</span>
                              )}
                            </span>
                            <span className="picker-macros">
                              {row.cost > 0 && `$${row.cost.toFixed(2)} · `}
                              for {row.meals.join(', ')}
                            </span>
                          </label>
                          {row.backups.length > 0 && (
                            <span className="buy-instead">
                              <label htmlFor={`buy-instead-${groupIndex}-${rowIndex}`}>Buy instead</label>
                              <select
                                id={`buy-instead-${groupIndex}-${rowIndex}`}
                                value={row.swappedTo ?? ''}
                                onChange={(e) => chooseBackup(row.key, e.target.value)}
                              >
                                <option value="">Primary: {row.primaryName}</option>
                                {row.backups.map((backup) => (
                                  <option key={backup.id} value={backup.id}>
                                    {(typeof backup.name === 'string' && backup.name.trim()) || row.primaryName}
                                  </option>
                                ))}
                              </select>
                            </span>
                          )}
                          <StoreSearchLinks
                            key={row.swappedTo ?? 'primary'}
                            name={row.name}
                            brand=""
                            barcode={row.barcode}
                            defaultStore={storeIdFromUrl(row.productUrl)}
                          />
                          {row.productUrl && (
                            <a href={row.productUrl} target="_blank" rel="noopener noreferrer" className="product-link">
                              Open
                            </a>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}

                {grandTotal > 0 && (
                  <div className="macro-totals">
                    <h3>Estimated total</h3>
                    <div className="macro-item">
                      <span className="macro-label">Prorated by how much of each container you use:</span>
                      <span className="macro-value">${grandTotal.toFixed(2)}</span>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default ShoppingList;
