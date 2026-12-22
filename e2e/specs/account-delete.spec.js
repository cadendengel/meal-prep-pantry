import {
  test, expect, seedMeal, seedPantryItem, fillAndSettle,
  uniqueEmail, uniqueClientIp, TEST_PASSWORD,
} from '../fixtures.js';

/**
 * Account deletion: DELETE /api/user and the Delete account section in
 * Settings. Every test works on its own freshly registered accounts.
 */

const bearer = (token) => ({ authorization: `Bearer ${token}` });

async function registerAccount(api) {
  const email = uniqueEmail();
  const response = await api.post('/api/auth/register', {
    headers: { 'x-forwarded-for': uniqueClientIp() },
    data: { name: 'Other User', email, password: TEST_PASSWORD },
  });
  expect(response.status(), 'registration should succeed').toBe(201);
  const body = await response.json();
  return { email, token: body.token, user: body.user };
}

async function loginStatus(api, email, password = TEST_PASSWORD) {
  const response = await api.post('/api/auth/login', {
    headers: { 'x-forwarded-for': uniqueClientIp() },
    data: { email, password },
  });
  return response.status();
}

async function listOf(api, token, path, key) {
  const response = await api.get(path, { headers: bearer(token) });
  expect(response.status(), `${path} should answer 200`).toBe(200);
  return (await response.json())[key];
}

function isDeleteUser(request) {
  return request.method() === 'DELETE' && new URL(request.url()).pathname === '/api/user';
}

async function openSettings(page) {
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Delete account' })).toBeVisible();
}

test.describe('delete account', () => {
  test('deletes the account and its data from Settings, signs out, and spares other accounts', async ({
    signedInPage: page, api, account,
  }) => {
    const other = await registerAccount(api);
    await seedMeal(api, account.token, { name: 'Doomed Meal' });
    await seedPantryItem(api, account.token, { name: 'Doomed Rice' });
    await seedMeal(api, other.token, { name: 'Kept Meal' });
    await seedPantryItem(api, other.token, { name: 'Kept Rice' });

    await openSettings(page);
    await fillAndSettle(page.getByLabel('Password', { exact: true }), TEST_PASSWORD);

    // Hold the request until the pending state has been checked.
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    await page.route('**/api/user', async (route) => {
      if (route.request().method() === 'DELETE') await gate;
      await route.continue();
    });

    await expect(page.getByText('every meal and every item')).toBeVisible();
    await page.getByRole('button', { name: 'Delete account' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Delete your account?' });
    await expect(dialog).toContainText('Your account, meals and items will be removed permanently. This cannot be undone.');

    const request = page.waitForRequest(isDeleteUser);
    const response = page.waitForResponse((r) => isDeleteUser(r.request()));
    await dialog.getByRole('button', { name: 'Delete account' }).click();
    await expect(dialog).toBeHidden();

    const pending = page.locator('form', { hasText: 'Delete account' }).getByRole('button');
    await expect(pending).toHaveText('Deleting...');
    await expect(pending).toBeDisabled();
    expect(JSON.parse((await request).postData())).toEqual({ password: TEST_PASSWORD });
    release();

    const res = await response;
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ deleted: { meals: 1, ingredients: 1 } });

    // Signed out, on the landing page.
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: /Meal Prep Pantry/ })).toBeVisible();
    await expect(page.getByText('Unauthorized')).toHaveCount(0);
    await expect(page.getByText('User not found')).toHaveCount(0);
    const stored = await page.evaluate(() => ({
      token: localStorage.getItem('token'),
      user: localStorage.getItem('user'),
    }));
    expect(stored).toEqual({ token: null, user: null });

    expect(await loginStatus(api, account.email)).toBe(401);

    // The old token reaches nothing: authenticateRequest rejects a token
    // whose account no longer exists.
    for (const path of ['/api/meals', '/api/ingredients', '/api/user/profile']) {
      const r = await api.get(path, { headers: bearer(account.token) });
      expect(r.status(), `${path} with the deleted account's token`).toBe(401);
    }

    // The other account is untouched.
    const meals = await listOf(api, other.token, '/api/meals', 'meals');
    expect(meals.map((m) => m.name)).toEqual(['Kept Meal']);
    const pantry = await listOf(api, other.token, '/api/ingredients', 'ingredients');
    expect(pantry.map((i) => i.name)).toEqual(['Kept Rice']);
    const profile = await api.get('/api/user/profile', { headers: bearer(other.token) });
    expect(profile.status()).toBe(200);
    expect(await loginStatus(api, other.email)).toBe(200);
  });

  test('a wrong password shows an error, keeps the session and deletes nothing', async ({
    signedInPage: page, api, account,
  }) => {
    await seedMeal(api, account.token, { name: 'Still Here' });

    await openSettings(page);
    await fillAndSettle(page.getByLabel('Password', { exact: true }), 'not-my-password');
    await page.getByRole('button', { name: 'Delete account' }).click();

    const response = page.waitForResponse((r) => isDeleteUser(r.request()));
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete account' }).click();
    const res = await response;
    expect(res.status()).toBe(400);

    await expect(page.locator('.toast-error')).toContainText('Password is incorrect');
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('button', { name: 'Delete account' })).toBeEnabled();
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe(account.token);

    const meals = await listOf(api, account.token, '/api/meals', 'meals');
    expect(meals.map((m) => m.name)).toEqual(['Still Here']);
  });

  test('Cancel and Escape close the dialog without sending anything', async ({
    signedInPage: page,
  }) => {
    const sent = [];
    page.on('request', (r) => {
      if (isDeleteUser(r)) sent.push(r.url());
    });

    await openSettings(page);
    await fillAndSettle(page.getByLabel('Password', { exact: true }), TEST_PASSWORD);
    const dialog = page.getByRole('alertdialog', { name: 'Delete your account?' });

    await page.getByRole('button', { name: 'Delete account' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole('button', { name: 'Delete account' }).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await page.waitForLoadState('networkidle');
    expect(sent).toEqual([]);
    await expect(page).toHaveURL(/\/settings$/);
  });

  test('an empty password is refused before the dialog opens', async ({ signedInPage: page }) => {
    await openSettings(page);
    await page.getByRole('button', { name: 'Delete account' }).click();
    await expect(page.locator('.toast-error')).toContainText('Password');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  test('the endpoint validates the method, token and password', async ({ api, account }) => {
    const options = await api.fetch('/api/user', { method: 'OPTIONS' });
    expect(options.status()).toBe(204);
    expect(options.headers().allow).toBe('DELETE');

    for (const method of ['GET', 'POST']) {
      const r = await api.fetch('/api/user', {
        method, headers: bearer(account.token), data: { password: TEST_PASSWORD },
      });
      expect(r.status(), method).toBe(405);
      expect(r.headers().allow).toBe('DELETE');
    }

    const noToken = await api.delete('/api/user', { data: { password: TEST_PASSWORD } });
    expect(noToken.status()).toBe(401);
    expect(await noToken.json()).toEqual({ error: 'Unauthorized' });

    const noPassword = await api.delete('/api/user', { headers: bearer(account.token), data: {} });
    expect(noPassword.status()).toBe(400);
    expect(await noPassword.json()).toEqual({ error: 'Password is required' });

    const notText = await api.delete('/api/user', {
      headers: bearer(account.token), data: { password: 12345 },
    });
    expect(notText.status()).toBe(400);
    expect(await notText.json()).toEqual({ error: 'Password is required' });

    // Ten attempts per account per window; the eleventh is limited.
    for (let i = 0; i < 10; i += 1) {
      const wrong = await api.delete('/api/user', {
        headers: bearer(account.token), data: { password: `wrong-${i}` },
      });
      expect(wrong.status()).toBe(400);
      expect(await wrong.json()).toEqual({ error: 'Password is incorrect' });
    }
    const limited = await api.delete('/api/user', {
      headers: bearer(account.token), data: { password: TEST_PASSWORD },
    });
    expect(limited.status()).toBe(429);
    expect(Number(limited.headers()['retry-after'])).toBeGreaterThan(0);

    // Nothing was deleted along the way.
    const profile = await api.get('/api/user/profile', { headers: bearer(account.token) });
    expect(profile.status()).toBe(200);
  });

  test('an account with no meals or pantry items deletes cleanly', async ({ api, account }) => {
    const r = await api.delete('/api/user', {
      headers: bearer(account.token), data: { password: TEST_PASSWORD },
    });
    expect(r.status()).toBe(200);
    expect(await r.json()).toEqual({ deleted: { meals: 0, ingredients: 0 } });
    expect(await loginStatus(api, account.email)).toBe(401);
  });

  test('fits a 390 px screen with the dialog open and closed', async ({ signedInPage: page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openSettings(page);
    await page.waitForLoadState('networkidle');

    const scrollWidth = () => page.evaluate(() => document.documentElement.scrollWidth);
    const section = page.locator('form', { hasText: 'Delete account' });

    for (const part of [
      section.getByText('permanently deletes your account'),
      page.getByLabel('Password', { exact: true }),
      page.getByRole('button', { name: 'Delete account' }),
    ]) {
      await part.scrollIntoViewIfNeeded();
      await expect(part).toBeInViewport({ ratio: 1 });
    }
    expect(await scrollWidth()).toBeLessThanOrEqual(390);

    await fillAndSettle(page.getByLabel('Password', { exact: true }), TEST_PASSWORD);
    await page.getByRole('button', { name: 'Delete account' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByRole('button', { name: 'Delete account' })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
    expect(await scrollWidth()).toBeLessThanOrEqual(390);
  });

  test('the section renders when the profile fails to load', async ({ signedInPage: page }) => {
    await page.route('**/api/user/profile', (route) =>
      route.fulfill({ status: 500, json: { error: 'Internal server error' } })
    );
    await page.goto('/settings');
    await expect(page.locator('.error-message')).toContainText('Internal server error');
    await expect(page.getByRole('heading', { name: 'Delete account' })).toBeVisible();
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  });
});
