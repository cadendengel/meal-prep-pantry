import { describe, it, expect, beforeEach, vi } from 'vitest';

// The module reads import.meta.env and localStorage at import time, so the
// environment is installed before the import.
function installStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  return store;
}

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
  };
}

function textResponse(status, body = '<!doctype html>') {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'text/html' },
    json: async () => {
      throw new Error('not json');
    },
    text: async () => body,
  };
}

let store;
let api;

beforeEach(async () => {
  store = installStorage();
  vi.resetModules();
  api = await import('../api.js');
});

describe('token storage', () => {
  it('reports no session when nothing is stored', () => {
    expect(api.isAuthenticated()).toBe(false);
    expect(api.getCurrentUser()).toBeNull();
  });

  it('round-trips a saved user', () => {
    api.saveCurrentUser({ id: '1', name: 'Ada', email: 'ada@example.com' });
    expect(api.getCurrentUser()).toEqual({ id: '1', name: 'Ada', email: 'ada@example.com' });
  });

  it('clears corrupt user JSON instead of throwing', () => {
    store.set('user', '{not valid json');
    expect(() => api.getCurrentUser()).not.toThrow();
    expect(api.getCurrentUser()).toBeNull();
    expect(store.has('user')).toBe(false);
  });

  it('rejects a stored user with the wrong shape', () => {
    store.set('user', JSON.stringify({ id: '1' }));
    expect(api.getCurrentUser()).toBeNull();
  });

  it('rejects stored null', () => {
    store.set('user', 'null');
    expect(api.getCurrentUser()).toBeNull();
  });

  it('survives localStorage throwing on read', () => {
    globalThis.localStorage.getItem = () => {
      throw new Error('storage disabled');
    };
    expect(() => api.getCurrentUser()).not.toThrow();
    expect(api.getCurrentUser()).toBeNull();
    expect(api.isAuthenticated()).toBe(false);
  });
});

describe('login and logout', () => {
  it('stores the token returned by the server', async () => {
    globalThis.fetch = vi.fn(async () =>
      jsonResponse(200, { token: 'tok-123', user: { id: '1', name: 'Ada', email: 'a@b.co' } })
    );
    const user = await api.login('a@b.co', 'secret');
    expect(user.name).toBe('Ada');
    expect(store.get('token')).toBe('tok-123');
    expect(api.isAuthenticated()).toBe(true);
  });

  it('sends the bearer header once a token exists', async () => {
    store.set('token', 'tok-123');
    globalThis.fetch = vi.fn(async () => jsonResponse(200, { meals: [] }));
    await api.getMeals();
    const [, config] = globalThis.fetch.mock.calls[0];
    expect(config.headers.Authorization).toBe('Bearer tok-123');
  });

  it('sends no bearer header when logged out', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse(200, { meals: [] }));
    await api.getMeals();
    const [, config] = globalThis.fetch.mock.calls[0];
    expect(config.headers.Authorization).toBeUndefined();
  });

  it('clears both keys on logout', () => {
    store.set('token', 'tok-123');
    api.saveCurrentUser({ id: '1', name: 'Ada', email: 'a@b.co' });
    api.logout();
    expect(store.has('token')).toBe(false);
    expect(store.has('user')).toBe(false);
  });
});

describe('changePassword', () => {
  it('posts both passwords and stores the fresh token', async () => {
    store.set('token', 'old-token');
    api.saveCurrentUser({ id: '1', name: 'Ada', email: 'a@b.co' });
    globalThis.fetch = vi.fn(async () =>
      jsonResponse(200, { token: 'new-token', user: { id: '1', name: 'Ada', email: 'a@b.co' } })
    );

    const user = await api.changePassword('old-secret', 'new-secret');

    const [url, config] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/user/password');
    expect(config.method).toBe('POST');
    expect(config.headers.Authorization).toBe('Bearer old-token');
    expect(JSON.parse(config.body)).toEqual({ currentPassword: 'old-secret', newPassword: 'new-secret' });
    expect(user).toEqual({ id: '1', name: 'Ada', email: 'a@b.co' });
    expect(store.get('token')).toBe('new-token');
    expect(JSON.parse(store.get('user')).name).toBe('Ada');
  });

  it('keeps the session and surfaces the message on a wrong current password', async () => {
    store.set('token', 'old-token');
    const listener = vi.fn();
    api.onSessionExpired(listener);
    globalThis.fetch = vi.fn(async () => jsonResponse(400, { error: 'Current password is incorrect' }));

    await expect(api.changePassword('wrong', 'new-secret')).rejects.toThrow('Current password is incorrect');
    expect(store.get('token')).toBe('old-token');
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('401 session expiry', () => {
  it('clears the session and notifies listeners', async () => {
    store.set('token', 'expired-token');
    api.saveCurrentUser({ id: '1', name: 'Ada', email: 'a@b.co' });

    const listener = vi.fn();
    api.onSessionExpired(listener);

    globalThis.fetch = vi.fn(async () => jsonResponse(401, { error: 'Unauthorized' }));

    await expect(api.getMeals()).rejects.toThrow(/session has expired/i);

    expect(store.has('token')).toBe(false);
    expect(store.has('user')).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(api.isAuthenticated()).toBe(false);
  });

  it('marks the thrown error as a session expiry', async () => {
    store.set('token', 'expired-token');
    api.saveCurrentUser({ id: '1', name: 'Ada', email: 'a@b.co' });
    globalThis.fetch = vi.fn(async () => jsonResponse(401, { error: 'Unauthorized' }));

    const err = await api.createMeal({ name: 'x' }).catch((e) => e);

    expect(err).toBeInstanceOf(Error);
    expect(err.sessionExpired).toBe(true);
    expect(err.message).toBe('Your session has expired. Please log in again.');
    expect(store.has('token')).toBe(false);
    expect(store.has('user')).toBe(false);
  });

  it('does not mark other errors as a session expiry', async () => {
    store.set('token', 'good-token');
    globalThis.fetch = vi.fn(async () => jsonResponse(400, { error: 'Bad meal' }));

    const err = await api.createMeal({ name: 'x' }).catch((e) => e);

    expect(err.message).toBe('Bad meal');
    expect(err.sessionExpired).toBeUndefined();
  });

  it('does not fire for a 401 when no token was sent', async () => {
    const listener = vi.fn();
    api.onSessionExpired(listener);
    globalThis.fetch = vi.fn(async () => jsonResponse(401, { error: 'Unauthorized' }));

    await expect(api.getMeals()).rejects.toThrow('Unauthorized');
    expect(listener).not.toHaveBeenCalled();
  });

  it('does not fire on a 403 or a 500', async () => {
    store.set('token', 'tok-123');
    const listener = vi.fn();
    api.onSessionExpired(listener);

    globalThis.fetch = vi.fn(async () => jsonResponse(403, { error: 'Forbidden' }));
    await expect(api.getMeals()).rejects.toThrow('Forbidden');

    globalThis.fetch = vi.fn(async () => jsonResponse(500, { error: 'Internal server error' }));
    await expect(api.getMeals()).rejects.toThrow('Internal server error');

    expect(listener).not.toHaveBeenCalled();
    expect(store.get('token')).toBe('tok-123');
  });

  it('stops notifying after unsubscribe', async () => {
    store.set('token', 'tok-123');
    const listener = vi.fn();
    const unsubscribe = api.onSessionExpired(listener);
    unsubscribe();

    globalThis.fetch = vi.fn(async () => jsonResponse(401, { error: 'Unauthorized' }));
    await expect(api.getMeals()).rejects.toThrow(/session has expired/i);
    expect(listener).not.toHaveBeenCalled();
  });

  it('a throwing listener does not break the caller', async () => {
    store.set('token', 'tok-123');
    api.onSessionExpired(() => {
      throw new Error('listener blew up');
    });
    const good = vi.fn();
    api.onSessionExpired(good);

    globalThis.fetch = vi.fn(async () => jsonResponse(401, { error: 'Unauthorized' }));
    await expect(api.getMeals()).rejects.toThrow(/session has expired/i);
    expect(good).toHaveBeenCalledTimes(1);
  });
});

describe('error handling', () => {
  it('surfaces the server error message', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse(400, { error: 'Meal name is required' }));
    await expect(api.createMeal({})).rejects.toThrow('Meal name is required');
  });

  it('reports the status when the body is not JSON', async () => {
    globalThis.fetch = vi.fn(async () => textResponse(502));
    await expect(api.getMeals()).rejects.toThrow('Request failed (502)');
  });

  it('rejects a 200 that is not JSON', async () => {
    globalThis.fetch = vi.fn(async () => textResponse(200));
    await expect(api.getMeals()).rejects.toThrow(/unexpected response format/i);
  });
});

describe('meal endpoints', () => {
  beforeEach(() => {
    store.set('token', 'tok-123');
  });

  it('encodes the id in the query string', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse(200, { meal: { id: 'a b/c' } }));
    await api.getMeal('a b/c');
    expect(globalThis.fetch.mock.calls[0][0]).toBe('/api/meal?id=a%20b%2Fc');
  });

  it('posts to /meals when creating', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse(201, { meal: { id: '1' } }));
    await api.createMeal({ name: 'Bowl', servingsPerMeal: 2 });
    const [url, config] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/meals');
    expect(config.method).toBe('POST');
    expect(JSON.parse(config.body).name).toBe('Bowl');
  });

  it('uses PUT and DELETE against /meal', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse(200, { meal: { id: '1' }, message: 'ok' }));
    await api.updateMeal('1', { name: 'Bowl', servingsPerMeal: 2 });
    expect(globalThis.fetch.mock.calls[0][1].method).toBe('PUT');

    await api.deleteMeal('1');
    expect(globalThis.fetch.mock.calls[1][1].method).toBe('DELETE');
  });
});

describe('deleteAccount', () => {
  beforeEach(() => {
    store.set('token', 'tok-123');
    store.set('user', JSON.stringify({ id: '1', name: 'Ada', email: 'ada@example.com' }));
  });

  it('sends DELETE /user with the password and clears the session on success', async () => {
    globalThis.fetch = vi.fn(async () =>
      jsonResponse(200, { deleted: { meals: 2, ingredients: 3 } })
    );

    await expect(api.deleteAccount('secret-1')).resolves.toEqual({ meals: 2, ingredients: 3 });

    const [url, config] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/user');
    expect(config.method).toBe('DELETE');
    expect(JSON.parse(config.body)).toEqual({ password: 'secret-1' });
    expect(config.headers.Authorization).toBe('Bearer tok-123');
    expect(store.has('token')).toBe(false);
    expect(store.has('user')).toBe(false);
  });

  it('keeps the session and reports the server message on a wrong password', async () => {
    const listener = vi.fn();
    api.onSessionExpired(listener);
    globalThis.fetch = vi.fn(async () => jsonResponse(400, { error: 'Password is incorrect' }));

    await expect(api.deleteAccount('wrong')).rejects.toThrow('Password is incorrect');
    expect(store.get('token')).toBe('tok-123');
    expect(store.has('user')).toBe(true);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('getPantryIngredient', () => {
  beforeEach(() => {
    store.set('token', 'tok-123');
  });

  it('gets one item by its encoded id', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse(200, { ingredient: { id: 'a b/c', name: 'Oats' } }));
    await expect(api.getPantryIngredient('a b/c')).resolves.toEqual({ id: 'a b/c', name: 'Oats' });
    const [url, config] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/ingredient?id=a%20b%2Fc');
    expect(config.method).toBe('GET');
  });

  it('rejects when the item is not found', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse(404, { error: 'Ingredient not found' }));
    await expect(api.getPantryIngredient('x')).rejects.toThrow('Ingredient not found');
  });
});

describe('getPantry', () => {
  it('returns the list sorted by name, ignoring case, whatever order the API sends', async () => {
    globalThis.fetch = vi.fn(async () =>
      jsonResponse(200, {
        ingredients: [{ id: '1', name: 'Zucchini' }, { id: '2', name: 'apple' }, { id: '3', name: 'Bread' }],
      })
    );

    const items = await api.getPantry();
    expect(items.map((i) => i.name)).toEqual(['apple', 'Bread', 'Zucchini']);
  });

  it('leaves findPantryByBarcode returning the first matching row', async () => {
    globalThis.fetch = vi.fn(async () =>
      jsonResponse(200, { ingredients: [{ id: '1', name: 'Zucchini' }, { id: '2', name: 'apple' }] })
    );

    await expect(api.findPantryByBarcode('123')).resolves.toMatchObject({ id: '1', name: 'Zucchini' });
  });
});

describe('lookupProduct', () => {
  it('calls GET /api/product with the GTIN and the signal, and returns the body', async () => {
    store.set('token', 'tok-123');
    const body = { gtin: '09999999999994', product: { name: 'Oats' }, source: 'openfoodfacts', cached: false, stale: false, reason: null };
    globalThis.fetch = vi.fn(async () => jsonResponse(200, body));
    const controller = new AbortController();

    await expect(api.lookupProduct('09999999999994', { signal: controller.signal })).resolves.toEqual(body);

    const [url, config] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/product?gtin=09999999999994');
    expect(config.method).toBe('GET');
    expect(config.signal).toBe(controller.signal);
    expect(config.headers.Authorization).toBe('Bearer tok-123');
  });

  it('ends the session on a 401, as other calls do', async () => {
    store.set('token', 'expired-token');
    api.saveCurrentUser({ id: '1', name: 'Ada', email: 'a@b.co' });
    const listener = vi.fn();
    api.onSessionExpired(listener);
    globalThis.fetch = vi.fn(async () => jsonResponse(401, { error: 'Unauthorized' }));

    const err = await api.lookupProduct('09999999999994').catch((e) => e);

    expect(err.sessionExpired).toBe(true);
    expect(store.has('token')).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('findKrogerStores', () => {
  it('calls GET /api/product with the ZIP and returns the locations', async () => {
    store.set('token', 'tok-123');
    const locations = [{ locationId: '01400943', chain: 'KROGER', name: 'Kroger Downtown', address: '100 Main St', city: 'Cincinnati', state: 'OH', zipCode: '45202' }];
    globalThis.fetch = vi.fn(async () => jsonResponse(200, { locations }));

    await expect(api.findKrogerStores('45202')).resolves.toEqual(locations);

    const [url, config] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/product?zip=45202');
    expect(config.method).toBe('GET');
    expect(config.headers.Authorization).toBe('Bearer tok-123');
  });

  it('returns an empty list when locations is missing', async () => {
    store.set('token', 'tok-123');
    globalThis.fetch = vi.fn(async () => jsonResponse(200, {}));
    await expect(api.findKrogerStores('45202')).resolves.toEqual([]);
  });

  it('encodes the ZIP', async () => {
    store.set('token', 'tok-123');
    globalThis.fetch = vi.fn(async () => jsonResponse(200, { locations: [] }));
    await api.findKrogerStores('45&x=1');
    expect(globalThis.fetch.mock.calls[0][0]).toBe('/api/product?zip=45%26x%3D1');
  });

  it("throws the API's message on an error answer", async () => {
    store.set('token', 'tok-123');
    globalThis.fetch = vi.fn(async () => jsonResponse(503, { error: 'Kroger lookup is not configured' }));
    await expect(api.findKrogerStores('45202')).rejects.toThrow('Kroger lookup is not configured');
  });

  it('ends the session on a 401, as other calls do', async () => {
    store.set('token', 'expired-token');
    const listener = vi.fn();
    api.onSessionExpired(listener);
    globalThis.fetch = vi.fn(async () => jsonResponse(401, { error: 'Unauthorized' }));

    const err = await api.findKrogerStores('45202').catch((e) => e);

    expect(err.sessionExpired).toBe(true);
    expect(store.has('token')).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('getKrogerPrice', () => {
  it('calls GET /api/product with the UPC and store id and returns the product', async () => {
    store.set('token', 'tok-123');
    const product = { found: true, regularPrice: 3.49, promoPrice: 2.99 };
    globalThis.fetch = vi.fn(async () => jsonResponse(200, { product }));

    await expect(api.getKrogerPrice('0001111060903', '01400943')).resolves.toEqual(product);

    const [url, config] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/product?upc=0001111060903&locationId=01400943');
    expect(config.method).toBe('GET');
    expect(config.headers.Authorization).toBe('Bearer tok-123');
  });

  it('treats a missing product as not found', async () => {
    store.set('token', 'tok-123');
    globalThis.fetch = vi.fn(async () => jsonResponse(200, {}));
    await expect(api.getKrogerPrice('0001111060903', '01400943')).resolves.toEqual({ found: false });
  });

  it("throws the API's message on a 429", async () => {
    store.set('token', 'tok-123');
    globalThis.fetch = vi.fn(async () => jsonResponse(429, { error: 'Too many Kroger lookups. Please try again later.' }));
    await expect(api.getKrogerPrice('0001111060903', '01400943'))
      .rejects.toThrow('Too many Kroger lookups. Please try again later.');
  });

  it('ends the session on a 401, as other calls do', async () => {
    store.set('token', 'expired-token');
    globalThis.fetch = vi.fn(async () => jsonResponse(401, { error: 'Unauthorized' }));

    const err = await api.getKrogerPrice('0001111060903', '01400943').catch((e) => e);

    expect(err.sessionExpired).toBe(true);
    expect(store.has('token')).toBe(false);
  });
});
