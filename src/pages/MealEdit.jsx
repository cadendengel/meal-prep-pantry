import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import MealForm from '../components/MealForm.jsx';
import AppNav from '../components/AppNav.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { useToast } from '../components/Toast.jsx';
import useUnsavedChanges from '../hooks/useUnsavedChanges.js';
import { getMeal, createMeal, updateMeal } from '../utils/api.js';
import { calculateMealServingSize } from '../utils/mealCalc.js';
import {
  EMPTY_MEAL, saveMealDraft, peekMealDraft, takeMealDraft, clearMealDraft,
} from '../utils/mealDraft.js';
import { isSafeHttpUrl } from '../../lib/urlSafety.js';

function MealEdit({ user, onLogout, targets }) {
  const navigate = useNavigate();
  const { id } = useParams();
  const location = useLocation();
  const toast = useToast();
  const isEditing = !!id;

  // A meal whose save hit an expired session, kept for this path and user.
  // Read in an initializer so it is in place before MealForm's first render,
  // which copies its meal prop once. Only peeked here: StrictMode mounts the
  // component twice and keeps the second render, so a take here would leave
  // that render with nothing. The effect below removes it once committed.
  const [restored] = useState(() => peekMealDraft(location.pathname, user));

  const [meal, setMeal] = useState(restored || EMPTY_MEAL);
  const [loading, setLoading] = useState(isEditing && !restored);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // A restored meal is not saved yet, so the unsaved-changes guard is on.
  const [dirty, setDirty] = useState(!!restored);
  const [logoutPending, setLogoutPending] = useState(false);

  // Any in-app navigation away while dirty (nav links, Back, Cancel) is
  // held by the blocker until the dialog below is answered.
  const blocker = useUnsavedChanges(dirty && !saving);

  const restoredToastShown = useRef(false);
  useEffect(() => {
    if (!restored) return;
    // A draft restores once: reopening the form later starts empty.
    takeMealDraft(location.pathname, user);
    if (restoredToastShown.current) return;
    restoredToastShown.current = true;
    toast.info('Restored the meal you were saving when your session expired. Save it to keep it.');
    // Mount only: the draft belongs to the path and user this form opened with.
  }, [restored]);

  useEffect(() => {
    // The restored draft wins over the server copy.
    if (!isEditing || restored) return;

    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const found = await getMeal(id);
        if (!cancelled) setMeal(found);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Meal not found');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [id, isEditing, restored]);

  const handleDirtyChange = useCallback(() => setDirty(true), []);

  // Logout unmounts this form without a navigation for the blocker to hold,
  // so it has to ask here, before the session is cleared.
  const handleLogout = () => {
    if (dirty && !saving) setLogoutPending(true);
    else onLogout();
  };

  const confirmLeave = () => {
    // The edits are discarded, so the form is clean again. The route
    // boundary (keyed by pathname) also remounts MealEdit on the next
    // URL, but the guard should not depend on that.
    setDirty(false);
    if (logoutPending) {
      setLogoutPending(false);
      onLogout();
    } else {
      blocker.proceed?.();
    }
  };

  const cancelLeave = () => {
    setLogoutPending(false);
    // Also set if browser Back was pressed while the Logout dialog was up.
    blocker.reset?.();
  };

  const handleSave = async (updatedMeal) => {
    if (!updatedMeal.name.trim()) {
      toast.error('Meal name is required.');
      return;
    }

    if (!updatedMeal.servingsPerMeal || updatedMeal.servingsPerMeal <= 0) {
      toast.error('Servings per meal must be greater than 0.');
      return;
    }

    for (const ingredient of updatedMeal.ingredients) {
      if (ingredient.productUrl && ingredient.productUrl.trim()) {
        if (!isSafeHttpUrl(ingredient.productUrl.trim())) {
          toast.error(`${ingredient.name || 'An ingredient'} has an invalid product URL. Use a full http:// or https:// address.`);
          return;
        }
      }
    }

    // Store one representative serving size, taken from the first group
    // present. A group combines units that convert into each other (g + oz
    // into g, cup + tbsp into ml); meals mixing units that cannot convert
    // show each group separately in the form and store only the first.
    const calc = calculateMealServingSize(updatedMeal.ingredients, updatedMeal.servingsPerMeal);
    let servingSize = null;
    let servingUnit = updatedMeal.servingUnit || 'g';
    let servingSizeUsesDensity = false;

    if (calc) {
      const units = Object.keys(calc.perServing);
      if (units.length > 0) {
        servingUnit = units[0];
        servingSize = parseFloat(calc.perServing[servingUnit].toFixed(2));
        servingSizeUsesDensity = calc.usesDensity === true && servingUnit === 'g';
      }
    }

    try {
      setSaving(true);
      setDirty(false);
      // Kept until the request settles: if the session expired, the app
      // logs out and this form unmounts, and the draft is what restores it
      // after the next login.
      saveMealDraft(location.pathname, user, updatedMeal);
      const payload = { ...updatedMeal, servingSize, servingUnit, servingSizeUsesDensity };
      if (isEditing) {
        await updateMeal(id, payload);
        toast.success(`Saved ${payload.name}.`);
      } else {
        await createMeal(payload);
        toast.success(`Created ${payload.name}.`);
      }
      clearMealDraft();
      navigate('/dashboard');
    } catch (err) {
      if (!err?.sessionExpired) clearMealDraft();
      setDirty(true);
      toast.error(err.message || 'Failed to save meal.');
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="loading">Loading...</div>;
  }

  if (error) {
    return (
      <div className="page-container">
        <AppNav user={user} onLogout={onLogout} />
        <main className="main-content">
          <div className="error-message">{error}</div>
          <button onClick={() => navigate('/dashboard')} className="btn btn-primary">
            Back to Dashboard
          </button>
        </main>
      </div>
    );
  }

  return (
    <div className="page-container">
      <AppNav user={user} onLogout={handleLogout} />

      <main className="main-content">
        <h2>{isEditing ? 'Edit Meal' : 'New Meal'}</h2>
        <MealForm
          key={id || 'new'}
          meal={meal}
          onSave={handleSave}
          onCancel={() => navigate('/dashboard')}
          onDirtyChange={handleDirtyChange}
          saving={saving}
          targets={targets}
        />
      </main>

      <ConfirmDialog
        open={blocker.state === 'blocked' || logoutPending}
        title="Discard your changes?"
        message="This meal has edits you have not saved. Leaving now loses them."
        confirmLabel="Discard and leave"
        cancelLabel="Keep editing"
        onConfirm={confirmLeave}
        onCancel={cancelLeave}
      />
    </div>
  );
}

export default MealEdit;
