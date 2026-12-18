/**
 * One pending meal draft per browser tab.
 *
 * When a meal save is rejected because the session expired, the app logs
 * the user out and the form is gone. The meal being saved is kept here, in
 * sessionStorage, so the same user gets it back on the same form after
 * logging in again. The draft is tied to the form's path and its owner
 * (user id, falling back to email), so another account on the tab never
 * sees it.
 *
 * Every function swallows storage errors: sessionStorage can be missing,
 * disabled or full, and a lost draft is better than a broken form.
 */

const KEY = 'pendingMealDraft';

export const EMPTY_MEAL = {
  name: '',
  notes: '',
  servingSize: null,
  servingUnit: 'g',
  servingsPerMeal: null,
  ingredients: [],
};

function ownerOf(user) {
  return user?.id || user?.email || null;
}

function removeKey() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to do. The draft is unreachable either way.
  }
}

/**
 * The stored draft, or null. Unreadable values are removed.
 */
function readDraft() {
  let raw;
  try {
    raw = sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
  if (raw === null || raw === undefined) return null;

  try {
    const draft = JSON.parse(raw);
    if (
      draft
      && typeof draft === 'object'
      && typeof draft.path === 'string'
      && draft.meal
      && typeof draft.meal === 'object'
      && !Array.isArray(draft.meal)
    ) {
      return draft;
    }
  } catch {
    // Fall through: treated as no draft.
  }
  removeKey();
  return null;
}

function ownedBy(draft, user) {
  if (!draft.owner || !user) return false;
  return draft.owner === user.id || draft.owner === user.email;
}

/**
 * Fill in every field MealForm reads, for drafts saved without them.
 */
function normalize(meal) {
  return {
    ...EMPTY_MEAL,
    ...meal,
    name: typeof meal.name === 'string' ? meal.name : '',
    notes: typeof meal.notes === 'string' ? meal.notes : '',
    ingredients: Array.isArray(meal.ingredients) ? meal.ingredients : [],
  };
}

/**
 * Keep the meal being saved on `path` for `user`, replacing any earlier draft.
 */
export function saveMealDraft(path, user, meal) {
  const owner = ownerOf(user);
  if (!owner) return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ path, owner, meal }));
  } catch {
    // Storage missing, disabled or full: the draft is not kept.
  }
}

/**
 * The draft for `path` and `user`, or null; storage is left as it is.
 * For render code, which React may run more than once (StrictMode).
 */
export function peekMealDraft(path, user) {
  const draft = readDraft();
  if (!draft || draft.path !== path || !ownedBy(draft, user)) return null;
  return normalize(draft.meal);
}

/**
 * The draft for `path` and `user`, removed from storage, or null (the
 * stored draft, if any, is left alone).
 */
export function takeMealDraft(path, user) {
  const meal = peekMealDraft(path, user);
  if (meal) removeKey();
  return meal;
}

/**
 * The path of `user`'s pending draft, or null.
 */
export function pendingMealDraftPath(user) {
  const draft = readDraft();
  return draft && ownedBy(draft, user) ? draft.path : null;
}

/**
 * Forget the pending draft.
 */
export function clearMealDraft() {
  removeKey();
}
