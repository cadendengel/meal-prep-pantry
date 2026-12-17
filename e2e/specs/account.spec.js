import {
  test, expect, fillAndSettle, uniqueClientIp, TEST_PASSWORD,
} from '../fixtures.js';

const NEW_PASSWORD = 'e2e-new-password-456';
const PASSWORD_ROUTE = '/api/user/password';

// Each login claims its own client address, so the per-IP login limiter
// never trips across the suite.
async function loginStatus(api, email, password) {
  const response = await api.post('/api/auth/login', {
    headers: { 'x-forwarded-for': uniqueClientIp() },
    data: { email, password },
  });
  return response.status();
}

async function fillPasswordForm(page, { current, next, confirm = next }) {
  await fillAndSettle(page.getByLabel('Current password'), current);
  await fillAndSettle(page.getByLabel('New password', { exact: true }), next);
  await fillAndSettle(page.getByLabel('Confirm new password'), confirm);
}

// Requests to the password route, recorded from the moment of the call.
function recordPasswordRequests(page) {
  const sent = [];
  page.on('request', (request) => {
    if (request.url().includes(PASSWORD_ROUTE)) sent.push(request);
  });
  return sent;
}

const submitButton = (page) => page.locator('form').getByRole('button', { name: 'Change password' });
const dialog = (page) => page.getByRole('alertdialog');

test.describe('change password in settings', () => {
  test('changes the password, keeps the session and the new password logs in', async ({
    signedInPage: page, api, account,
  }) => {
    await page.goto('/settings');
    await expect(page.getByLabel('Display name')).toHaveValue('E2E User');
    await fillPasswordForm(page, { current: TEST_PASSWORD, next: NEW_PASSWORD });

    await submitButton(page).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByRole('heading', { name: 'Change your password?' })).toBeVisible();

    const request = page.waitForRequest((r) => r.url().includes(PASSWORD_ROUTE));
    const response = page.waitForResponse((r) => r.url().includes(PASSWORD_ROUTE));
    await dialog(page).getByRole('button', { name: 'Change password' }).click();

    expect(JSON.parse((await request).postData())).toEqual({
      currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD,
    });
    const answer = await response;
    expect(answer.status()).toBe(200);
    const body = await answer.json();
    expect(body.user).toEqual({ id: account.user.id, name: 'E2E User', email: account.email });
    expect(body).not.toHaveProperty('user.password');

    await expect(page.locator('.toast-success')).toContainText('Password changed.');
    await expect(page.getByLabel('Current password')).toHaveValue('');
    await expect(page.getByLabel('New password', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('Confirm new password')).toHaveValue('');
    await expect(dialog(page)).toHaveCount(0);

    // The session continues on the fresh token.
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe(body.token);
    await page.reload();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByLabel('Display name')).toHaveValue('E2E User');

    expect(await loginStatus(api, account.email, NEW_PASSWORD)).toBe(200);
    expect(await loginStatus(api, account.email, TEST_PASSWORD)).toBe(401);
  });

  test('refuses a wrong current password without signing out', async ({
    signedInPage: page, api, account,
  }) => {
    await page.goto('/settings');
    await expect(page.getByLabel('Display name')).toHaveValue('E2E User');
    await fillPasswordForm(page, { current: 'not-my-password', next: NEW_PASSWORD });

    await submitButton(page).click();
    const response = page.waitForResponse((r) => r.url().includes(PASSWORD_ROUTE));
    await dialog(page).getByRole('button', { name: 'Change password' }).click();
    expect((await response).status()).toBe(400);

    await expect(page.locator('.toast-error')).toContainText('Current password is incorrect');
    await expect(page).toHaveURL(/\/settings$/);
    // The fields keep their values for another try.
    await expect(page.getByLabel('Current password')).toHaveValue('not-my-password');
    await expect(page.getByLabel('New password', { exact: true })).toHaveValue(NEW_PASSWORD);
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe(account.token);

    expect(await loginStatus(api, account.email, TEST_PASSWORD)).toBe(200);
  });

  test('sends nothing when the new passwords do not match', async ({ signedInPage: page }) => {
    await page.goto('/settings');
    const sent = recordPasswordRequests(page);
    await fillPasswordForm(page, {
      current: TEST_PASSWORD, next: NEW_PASSWORD, confirm: `${NEW_PASSWORD}-typo`,
    });

    await submitButton(page).click();

    await expect(page.locator('.toast-error')).toContainText('New passwords do not match.');
    await expect(dialog(page)).toHaveCount(0);
    expect(sent).toHaveLength(0);
  });

  test('Cancel and Escape close the dialog and send nothing', async ({ signedInPage: page }) => {
    await page.goto('/settings');
    const sent = recordPasswordRequests(page);
    await fillPasswordForm(page, { current: TEST_PASSWORD, next: NEW_PASSWORD });

    await submitButton(page).click();
    await expect(dialog(page)).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(page)).toHaveCount(0);

    await submitButton(page).click();
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);

    // The fields are untouched, and nothing reached the server.
    await expect(page.getByLabel('Current password')).toHaveValue(TEST_PASSWORD);
    expect(sent).toHaveLength(0);
  });

  test('fits a 390 px screen', async ({ signedInPage: page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/settings');
    await expect(page.getByLabel('Display name')).toHaveValue('E2E User');

    for (const field of [
      page.getByLabel('Current password'),
      page.getByLabel('New password', { exact: true }),
      page.getByLabel('Confirm new password'),
      submitButton(page),
    ]) {
      await field.scrollIntoViewIfNeeded();
      await expect(field).toBeInViewport({ ratio: 1 });
    }
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth).toBeLessThanOrEqual(390);
  });

  test('still renders when the profile fails to load', async ({ signedInPage: page }) => {
    await page.route('**/api/user/profile', (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ status: 500, json: { error: 'Internal server error' } })
        : route.continue()
    );
    await page.goto('/settings');

    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Change password' })).toBeVisible();
    await expect(page.getByLabel('Current password')).toBeVisible();
  });
});

test.describe('POST /api/user/password', () => {
  const post = (api, token, data) => api.post(PASSWORD_ROUTE, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
    data,
  });

  test('needs a token and validates the body', async ({ api, account }) => {
    const noToken = await post(api, null, { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD });
    expect(noToken.status()).toBe(401);
    expect(await noToken.json()).toEqual({ error: 'Unauthorized' });

    const cases = [
      [{}, 'Current and new password are required'],
      [{ currentPassword: TEST_PASSWORD, newPassword: '12345' }, 'Password must be at least 6 characters'],
      [{ currentPassword: TEST_PASSWORD, newPassword: 'a'.repeat(73) }, 'Password must be 72 bytes or fewer'],
      [{ currentPassword: TEST_PASSWORD, newPassword: TEST_PASSWORD },
        'New password must be different from the current one'],
    ];
    for (const [data, error] of cases) {
      const response = await post(api, account.token, data);
      expect(response.status(), JSON.stringify(data)).toBe(400);
      expect(await response.json()).toEqual({ error });
    }

    const get = await api.get(PASSWORD_ROUTE, { headers: { authorization: `Bearer ${account.token}` } });
    expect(get.status()).toBe(405);
    expect(get.headers().allow).toBe('POST');

    // Nothing above changed the password.
    expect(await loginStatus(api, account.email, TEST_PASSWORD)).toBe(200);
  });

  test('rate limits repeated wrong current passwords', async ({ api, account }) => {
    for (let i = 0; i < 10; i += 1) {
      const response = await post(api, account.token, { currentPassword: `wrong-${i}`, newPassword: NEW_PASSWORD });
      expect(response.status()).toBe(400);
      expect(await response.json()).toEqual({ error: 'Current password is incorrect' });
    }

    const limited = await post(api, account.token, { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD });
    expect(limited.status()).toBe(429);
    expect(Number(limited.headers()['retry-after'])).toBeGreaterThan(0);
    expect(await limited.json()).toEqual({ error: 'Too many attempts. Please try again later.' });
  });
});
