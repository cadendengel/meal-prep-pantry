import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AppNav from '../components/AppNav.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { useToast } from '../components/Toast.jsx';
import {
  getProfile, updateProfile, getMeals, getPantry, saveCurrentUser, deleteAccount, changePassword, findKrogerStores,
} from '../utils/api.js';
import { readKrogerStore, saveKrogerStore, clearKrogerStore } from '../utils/krogerStore.js';
import { mealsToCsv, mealsToJson, pantryToCsv, downloadText, datedFilename } from '../utils/exportData.js';
import { reportInvalidField } from '../utils/formValidation.js';
import { MIN_PASSWORD_LENGTH } from '../../lib/passwordRules.js';

const TARGET_FIELDS = [
  ['calories', 'Daily calories', 'e.g. 2400'],
  ['protein', 'Daily protein (g)', 'e.g. 180'],
  ['carbs', 'Daily carbs (g)', 'e.g. 250'],
  ['fat', 'Daily fat (g)', 'e.g. 70'],
];

// Address and city of a Kroger store, skipping blank parts.
function storeAddressLine(store) {
  return [store?.address, store?.city]
    .filter((part) => typeof part === 'string' && part.trim())
    .join(', ');
}

function Settings({ user, onLogout, onProfileChange }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [name, setName] = useState(user?.name || '');
  const [targets, setTargets] = useState({ calories: '', protein: '', carbs: '', fat: '' });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [krogerZip, setKrogerZip] = useState('');
  const [krogerStores, setKrogerStores] = useState([]);
  const [findingStores, setFindingStores] = useState(false);
  const [krogerStore, setKrogerStore] = useState(readKrogerStore);

  // Only the newest profile load may write to the form. React's StrictMode
  // mounts twice in development, so two loads run; without this check the
  // second answer could land after the user started typing and overwrite it.
  const loadId = useRef(0);

  const loadProfile = useCallback(async () => {
    loadId.current += 1;
    const id = loadId.current;
    const isCurrent = () => id === loadId.current;
    setLoading(true);
    setLoadError('');
    try {
      const profile = await getProfile();
      if (!isCurrent()) return;
      setName(profile.name);
      setTargets({
        calories: profile.targets?.calories ?? '',
        protein: profile.targets?.protein ?? '',
        carbs: profile.targets?.carbs ?? '',
        fat: profile.targets?.fat ?? '',
      });
    } catch (error) {
      // The form must not render when the current values are unknown.
      // A blank form invites the user to save empty targets over the ones
      // already stored.
      if (!isCurrent()) return;
      setLoadError(error.message || 'Could not load your settings.');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
    // A load still running when the page unmounts must not write afterwards.
    return () => {
      loadId.current += 1;
    };
  }, [loadProfile]);

  const handleSave = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const updated = await updateProfile({ name, targets });
      saveCurrentUser({ id: updated.id, name: updated.name, email: updated.email });
      onProfileChange?.({ id: updated.id, name: updated.name, email: updated.email });
      toast.success('Settings saved.');
    } catch (error) {
      toast.error(error.message || 'Could not save your settings.');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordSubmit = (event) => {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match.');
      return;
    }
    setConfirmOpen(true);
  };

  // Stable, because ConfirmDialog re-runs its focus effect when onCancel changes.
  const closeConfirm = useCallback(() => setConfirmOpen(false), []);

  const confirmPasswordChange = async () => {
    setConfirmOpen(false);
    setChangingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password changed.');
    } catch (error) {
      toast.error(error.message || 'Could not change your password.');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleExport = async (format) => {
    setExporting(true);
    try {
      const [mealsResult, pantryResult] = await Promise.all([getMeals(), getPantry()]);
      const meals = Array.isArray(mealsResult) ? mealsResult : [];
      const pantry = Array.isArray(pantryResult) ? pantryResult : [];
      const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

      if (meals.length === 0 && pantry.length === 0) {
        toast.error('There is nothing to export yet.');
        return;
      }

      if (format === 'items-csv') {
        if (pantry.length === 0) {
          toast.error('Your items list is empty, so there is nothing to export.');
          return;
        }
        downloadText(datedFilename('items', 'csv'), pantryToCsv(pantry), 'text/csv');
        toast.success(`Exported ${plural(pantry.length, 'item')}.`);
      } else if (format === 'csv') {
        if (meals.length === 0) {
          toast.error('You have no meals to export yet. Use Export items CSV for your items.');
          return;
        }
        downloadText(datedFilename('meals', 'csv'), mealsToCsv(meals), 'text/csv');
        toast.success(`Exported ${plural(meals.length, 'meal')}.`);
      } else {
        downloadText(datedFilename('meals', 'json'), mealsToJson(meals, pantry), 'application/json');
        toast.success(`Exported ${plural(meals.length, 'meal')} and ${plural(pantry.length, 'pantry item')}.`);
      }
    } catch (error) {
      toast.error(error.message || 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  const handleFindStores = async (event) => {
    event.preventDefault();
    setFindingStores(true);
    try {
      const stores = await findKrogerStores(krogerZip);
      setKrogerStores(stores);
      if (stores.length === 0) {
        toast.error('No Kroger-family stores near that ZIP.');
      }
    } catch (error) {
      toast.error(error.message || 'Could not reach Kroger.');
    } finally {
      setFindingStores(false);
    }
  };

  const chooseKrogerStore = (store) => {
    setKrogerStore(saveKrogerStore({ locationId: store.locationId, name: store.name, address: store.address }));
  };

  const clearChosenKrogerStore = () => {
    clearKrogerStore();
    setKrogerStore(null);
  };

  const handleDeleteSubmit = (event) => {
    event.preventDefault();
    setConfirmingDelete(true);
  };

  // Stable, because ConfirmDialog's effect depends on it and re-focuses the
  // confirm button whenever it changes.
  const cancelDelete = useCallback(() => setConfirmingDelete(false), []);

  const confirmDelete = async () => {
    setConfirmingDelete(false);
    setDeleting(true);
    try {
      await deleteAccount(deletePassword);
      onLogout?.();
      navigate('/');
    } catch (error) {
      toast.error(error.message || 'Could not delete your account.');
      setDeleting(false);
    }
  };

  return (
    <div className="page-container">
      <AppNav user={user} onLogout={onLogout} />

      <main className="main-content">
        <div className="dashboard-header">
          <h2>Settings</h2>
          <button onClick={() => navigate('/dashboard')} className="btn btn-secondary">Back to Meals</button>
        </div>

        {loading ? (
          <div className="loading">Loading settings...</div>
        ) : loadError ? (
          <div className="form-section">
            <div className="error-message">{loadError}</div>
            <button type="button" className="btn btn-primary" onClick={loadProfile}>
              Try again
            </button>
          </div>
        ) : (
          <form onSubmit={handleSave} onInvalidCapture={reportInvalidField(toast)} className="meal-form">
            <div className="form-section">
              <h3>Profile</h3>
              <div className="form-row form-row-1">
                <div className="form-group">
                  <label htmlFor="settings-name">Display name</label>
                  <input id="settings-name" type="text" value={name}
                    onChange={(e) => setName(e.target.value)} required />
                </div>
              </div>
            </div>

            <div className="form-section">
              <h3>Daily macro targets</h3>
              <p className="page-intro">
                Optional. When set, each meal shows how one serving fits against these numbers.
                Leave a field empty to track nothing for it.
              </p>
              <div className="form-row form-row-4">
                {TARGET_FIELDS.map(([field, label, placeholder]) => (
                  <div className="form-group" key={field}>
                    <label htmlFor={`target-${field}`}>{label}</label>
                    <input
                      id={`target-${field}`}
                      type="number"
                      min="0"
                      step="1"
                      value={targets[field]}
                      placeholder={placeholder}
                      onChange={(e) => setTargets((t) => ({ ...t, [field]: e.target.value }))}
                      onWheel={(e) => e.currentTarget.blur()}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save settings'}
              </button>
            </div>
          </form>
        )}

        {/* Outside the profile ternary: changing the password does not
            depend on the profile having loaded. */}
        <form onSubmit={handlePasswordSubmit} onInvalidCapture={reportInvalidField(toast)} className="meal-form">
          <div className="form-section">
            <h3>Change password</h3>
            <div className="form-row form-row-1">
              <div className="form-group">
                <label htmlFor="settings-current-password">Current password</label>
                <input id="settings-current-password" type="password" autoComplete="current-password"
                  value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
              </div>
            </div>
            <div className="form-row form-row-1">
              <div className="form-group">
                <label htmlFor="settings-new-password">New password</label>
                <input id="settings-new-password" type="password" autoComplete="new-password"
                  minLength={MIN_PASSWORD_LENGTH} value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)} required />
              </div>
            </div>
            <div className="form-row form-row-1">
              <div className="form-group">
                <label htmlFor="settings-confirm-password">Confirm new password</label>
                <input id="settings-confirm-password" type="password" autoComplete="new-password"
                  minLength={MIN_PASSWORD_LENGTH} value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)} required />
              </div>
            </div>
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={changingPassword}>
                {changingPassword ? 'Changing...' : 'Change password'}
              </button>
            </div>
          </div>
        </form>

        <ConfirmDialog
          open={confirmOpen}
          title="Change your password?"
          message="You will stay signed in here. Other devices will need to sign in again with the new password."
          tone="primary"
          confirmLabel="Change password"
          onConfirm={confirmPasswordChange}
          onCancel={closeConfirm}
        />

        {/* Kept in this browser only (localStorage), never on the profile. */}
        <form onSubmit={handleFindStores} className="form-section">
          <h3>Kroger store</h3>
          <p className="page-intro">
            Pick a Kroger-family store to see an item's price there from its barcode on the Items page.
          </p>
          {krogerStore && (
            <div className="kroger-current">
              <p>
                Current store: {krogerStore.name || krogerStore.locationId}
                {krogerStore.address ? `, ${krogerStore.address}` : ''}
              </p>
              <button type="button" className="btn btn-secondary" onClick={clearChosenKrogerStore}>
                Clear
              </button>
            </div>
          )}
          <div className="form-row form-row-1">
            <div className="form-group">
              <label htmlFor="kroger-zip">ZIP code</label>
              <input id="kroger-zip" type="text" inputMode="numeric" maxLength={5} autoComplete="postal-code"
                value={krogerZip} onChange={(e) => setKrogerZip(e.target.value.replace(/\D/g, ''))} />
            </div>
          </div>
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={findingStores}>
              {findingStores ? 'Finding...' : 'Find stores'}
            </button>
          </div>
          {krogerStores.length > 0 && (
            <ul className="kroger-stores">
              {krogerStores.map((store) => (
                <li key={store.locationId}>
                  <span className="kroger-store-text">
                    <strong>{store.name || store.locationId}</strong>
                    {storeAddressLine(store) && <span> {storeAddressLine(store)}</span>}
                  </span>
                  <button type="button" className="btn btn-secondary"
                    aria-label={`Use this store: ${store.name || store.locationId}`}
                    onClick={() => chooseKrogerStore(store)}>
                    Use this store
                  </button>
                </li>
              ))}
            </ul>
          )}
        </form>

        <div className="form-section">
          <h3>Export your data</h3>
          <p className="page-intro">
            Download every meal and pantry item. CSV opens in a spreadsheet (one file for meals, one for the pantry). JSON keeps the full structure of both.
          </p>
          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={() => handleExport('csv')} disabled={exporting}>
              {exporting ? 'Preparing...' : 'Export CSV'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => handleExport('json')} disabled={exporting}>
              {exporting ? 'Preparing...' : 'Export JSON'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => handleExport('items-csv')} disabled={exporting}>
              {exporting ? 'Preparing...' : 'Export items CSV'}
            </button>
          </div>
        </div>

        <form onSubmit={handleDeleteSubmit} onInvalidCapture={reportInvalidField(toast)} className="form-section">
          <h3>Delete account</h3>
          <p className="page-intro">
            This permanently deletes your account, every meal and every pantry item. It cannot be undone.
            Export your data first if you want a copy.
          </p>
          <div className="form-row form-row-1">
            <div className="form-group">
              <label htmlFor="settings-delete-password">Password</label>
              <input
                id="settings-delete-password"
                type="password"
                autoComplete="current-password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="form-actions">
            <button type="submit" className="btn btn-danger" disabled={deleting}>
              {deleting ? 'Deleting...' : 'Delete account'}
            </button>
          </div>
        </form>
      </main>

      <ConfirmDialog
        open={confirmingDelete}
        title="Delete your account?"
        message="Your account, meals and pantry items will be removed permanently. This cannot be undone."
        tone="danger"
        confirmLabel="Delete account"
        onConfirm={confirmDelete}
        onCancel={cancelDelete}
      />
    </div>
  );
}

export default Settings;
