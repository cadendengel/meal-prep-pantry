import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  saveMealDraft, takeMealDraft, peekMealDraft, pendingMealDraftPath, clearMealDraft, EMPTY_MEAL,
} from '../mealDraft.js';

function installStorage() {
  const store = new Map();
  globalThis.sessionStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  return store;
}

function installThrowingStorage() {
  const fail = () => {
    throw new Error('storage disabled');
  };
  globalThis.sessionStorage = { getItem: fail, setItem: fail, removeItem: fail, clear: fail };
}

const ADA = { id: 'u1', name: 'Ada', email: 'ada@example.com' };
const BOB = { id: 'u2', name: 'Bob', email: 'bob@example.com' };
const MEAL = {
  name: 'Chili',
  notes: 'Spicy',
  servingSize: null,
  servingUnit: 'g',
  servingsPerMeal: 4,
  ingredients: [{ id: 'i1', name: 'Beans', servingsUsed: 2 }],
};

let store;

beforeEach(() => {
  store = installStorage();
});

afterEach(() => {
  delete globalThis.sessionStorage;
});

describe('saveMealDraft / takeMealDraft', () => {
  it('stores {path, owner, meal} under pendingMealDraft', () => {
    saveMealDraft('/meal/new', ADA, MEAL);
    expect(JSON.parse(store.get('pendingMealDraft'))).toEqual({
      path: '/meal/new', owner: 'u1', meal: MEAL,
    });
  });

  it('falls back to the email as owner when the user has no id', () => {
    saveMealDraft('/meal/new', { email: 'ada@example.com' }, MEAL);
    expect(JSON.parse(store.get('pendingMealDraft')).owner).toBe('ada@example.com');
    expect(takeMealDraft('/meal/new', ADA)).toEqual(MEAL);
  });

  it('stores nothing without a user', () => {
    saveMealDraft('/meal/new', null, MEAL);
    expect(store.has('pendingMealDraft')).toBe(false);
  });

  it('returns the meal once and removes the key', () => {
    saveMealDraft('/meal/new', ADA, MEAL);
    expect(takeMealDraft('/meal/new', ADA)).toEqual(MEAL);
    expect(store.has('pendingMealDraft')).toBe(false);
    expect(takeMealDraft('/meal/new', ADA)).toBeNull();
  });

  it('leaves the draft for another path', () => {
    saveMealDraft('/meal/abc/edit', ADA, MEAL);
    expect(takeMealDraft('/meal/new', ADA)).toBeNull();
    expect(takeMealDraft('/meal/xyz/edit', ADA)).toBeNull();
    expect(store.has('pendingMealDraft')).toBe(true);
    expect(takeMealDraft('/meal/abc/edit', ADA)).toEqual(MEAL);
  });

  it('never gives the draft to another account', () => {
    saveMealDraft('/meal/new', ADA, MEAL);
    expect(takeMealDraft('/meal/new', BOB)).toBeNull();
    expect(takeMealDraft('/meal/new', null)).toBeNull();
    expect(store.has('pendingMealDraft')).toBe(true);
    expect(takeMealDraft('/meal/new', ADA)).toEqual(MEAL);
  });

  it('replaces an earlier draft', () => {
    saveMealDraft('/meal/new', ADA, MEAL);
    saveMealDraft('/meal/abc/edit', ADA, { ...MEAL, name: 'Stew' });
    expect(takeMealDraft('/meal/new', ADA)).toBeNull();
    expect(takeMealDraft('/meal/abc/edit', ADA).name).toBe('Stew');
  });

  it('fills in fields a draft is missing', () => {
    store.set('pendingMealDraft', JSON.stringify({
      path: '/meal/new', owner: 'u1', meal: { name: 'Bare', servingsPerMeal: 2 },
    }));
    expect(takeMealDraft('/meal/new', ADA)).toEqual({
      ...EMPTY_MEAL, name: 'Bare', servingsPerMeal: 2, ingredients: [], notes: '',
    });
  });

  it('replaces wrong-typed ingredients, notes and name', () => {
    store.set('pendingMealDraft', JSON.stringify({
      path: '/meal/new', owner: 'u1', meal: { name: 5, notes: null, ingredients: 'x' },
    }));
    const meal = takeMealDraft('/meal/new', ADA);
    expect(meal.ingredients).toEqual([]);
    expect(meal.notes).toBe('');
    expect(meal.name).toBe('');
  });
});

describe('peekMealDraft', () => {
  it('returns the matching draft without removing it', () => {
    saveMealDraft('/meal/new', ADA, MEAL);
    expect(peekMealDraft('/meal/new', ADA)).toEqual(MEAL);
    expect(peekMealDraft('/meal/new', ADA)).toEqual(MEAL);
    expect(peekMealDraft('/meal/new', BOB)).toBeNull();
    expect(peekMealDraft('/meal/abc/edit', ADA)).toBeNull();
    expect(store.has('pendingMealDraft')).toBe(true);
  });
});

describe('pendingMealDraftPath', () => {
  it('returns the path for the owner only', () => {
    saveMealDraft('/meal/abc/edit', ADA, MEAL);
    expect(pendingMealDraftPath(ADA)).toBe('/meal/abc/edit');
    expect(pendingMealDraftPath({ id: 'other', email: 'ada@example.com' })).toBeNull();
    expect(pendingMealDraftPath(BOB)).toBeNull();
    expect(pendingMealDraftPath(null)).toBeNull();
    expect(store.has('pendingMealDraft')).toBe(true);
  });

  it('returns null with no draft', () => {
    expect(pendingMealDraftPath(ADA)).toBeNull();
  });
});

describe('clearMealDraft', () => {
  it('removes the draft', () => {
    saveMealDraft('/meal/new', ADA, MEAL);
    clearMealDraft();
    expect(store.has('pendingMealDraft')).toBe(false);
  });
});

describe('bad storage', () => {
  it('treats unreadable JSON as no draft and removes it', () => {
    store.set('pendingMealDraft', '{not json');
    expect(() => takeMealDraft('/meal/new', ADA)).not.toThrow();
    expect(store.has('pendingMealDraft')).toBe(false);

    store.set('pendingMealDraft', '{not json');
    expect(pendingMealDraftPath(ADA)).toBeNull();
    expect(store.has('pendingMealDraft')).toBe(false);
  });

  it('treats a wrong-shaped value as no draft and removes it', () => {
    for (const value of ['null', '42', '"text"', JSON.stringify({ path: 1, meal: {} }),
      JSON.stringify({ path: '/meal/new', owner: 'u1', meal: null }),
      JSON.stringify({ path: '/meal/new', owner: 'u1', meal: [] })]) {
      store.set('pendingMealDraft', value);
      expect(takeMealDraft('/meal/new', ADA)).toBeNull();
      expect(store.has('pendingMealDraft')).toBe(false);
    }
  });

  it('survives sessionStorage throwing', () => {
    installThrowingStorage();
    expect(() => saveMealDraft('/meal/new', ADA, MEAL)).not.toThrow();
    expect(takeMealDraft('/meal/new', ADA)).toBeNull();
    expect(pendingMealDraftPath(ADA)).toBeNull();
    expect(() => clearMealDraft()).not.toThrow();
  });

  it('survives sessionStorage being missing', () => {
    delete globalThis.sessionStorage;
    expect(() => saveMealDraft('/meal/new', ADA, MEAL)).not.toThrow();
    expect(takeMealDraft('/meal/new', ADA)).toBeNull();
    expect(pendingMealDraftPath(ADA)).toBeNull();
    expect(() => clearMealDraft()).not.toThrow();
  });

  it('survives a sessionStorage getter that throws', () => {
    delete globalThis.sessionStorage;
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError');
      },
    });
    expect(() => saveMealDraft('/meal/new', ADA, MEAL)).not.toThrow();
    expect(takeMealDraft('/meal/new', ADA)).toBeNull();
    expect(pendingMealDraftPath(ADA)).toBeNull();
    expect(() => clearMealDraft()).not.toThrow();
  });
});
