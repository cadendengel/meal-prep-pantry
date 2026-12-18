import {
  test, expect, seedMeal, fillAndSettle, TEST_PASSWORD, uniqueEmail, uniqueClientIp,
} from '../fixtures.js';

const RESTORED = /Restored the meal you were saving when your session expired/;

/**
 * Make the next request fail with a 401, as an expired or revoked token
 * would, then click Save Meal and wait for the landing page.
 *
 * @param {import('@playwright/test').Page} page
 */
async function saveWithRevokedToken(page) {
  await page.evaluate(() => localStorage.setItem('token', 'revoked-token'));
  await page.getByRole('button', { name: 'Save Meal' }).click();

  await expect(page).toHaveURL(/\/$/);
  // The save's error toast says it too; the landing notice is the one to check.
  await expect(page.locator('.error-message')).toContainText(/Your session has expired/);
}

/**
 * Log in through the landing form and wait for the page the app sends you
 * to: the dashboard unless a draft is waiting.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} email
 * @param {RegExp} [landsOn]
 */
async function logIn(page, email, landsOn = /\/dashboard$/) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Login' }).click();
  await expect(page).toHaveURL(landsOn);
}

test.describe('saving a meal when the session has expired', () => {
  test('a new meal comes back on /meal/new after logging in again', async ({
    signedInPage: page, account,
  }) => {
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Expired Session Chili');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '3');
    await fillAndSettle(page.getByLabel('Notes (optional)'), 'Typed before the 401');

    await saveWithRevokedToken(page);
    // Straight back to the form, without visiting the dashboard.
    await logIn(page, account.email, /\/meal\/new$/);

    await expect(page.getByLabel('Meal Name')).toHaveValue('Expired Session Chili');
    await expect(page.getByLabel('Servings Per Meal')).toHaveValue('3');
    await expect(page.getByLabel('Notes (optional)')).toHaveValue('Typed before the 401');
    await expect(page.getByText(RESTORED)).toHaveCount(1);

    // The restored form counts as unsaved.
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('alertdialog')).toContainText('Discard your changes?');
    await page.getByRole('button', { name: 'Keep editing' }).click();

    await page.getByRole('button', { name: 'Save Meal' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: 'Expired Session Chili' })).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem('pendingMealDraft'))).toBeNull();

    // A draft restores once.
    await page.goto('/meal/new');
    await expect(page.getByLabel('Meal Name')).toHaveValue('');
  });

  test('an edited meal comes back on its own edit page after logging in again', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token, { name: 'Saved Name' });
    const editPath = `/meal/${meal.id}/edit`;

    await page.goto(editPath);
    await expect(page.getByLabel('Meal Name')).toHaveValue('Saved Name');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Changed Name');

    await saveWithRevokedToken(page);
    await logIn(page, account.email, new RegExp(`${editPath}$`));

    await expect(page.getByLabel('Meal Name')).toHaveValue('Changed Name');
    await expect(page.getByText(RESTORED)).toHaveCount(1);

    await page.getByRole('button', { name: 'Save Meal' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: 'Changed Name' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Saved Name' })).toHaveCount(0);
  });

  test('another account logging in on the tab does not get the draft', async ({
    signedInPage: page, api, account,
  }) => {
    const otherEmail = uniqueEmail();
    const response = await api.post('/api/auth/register', {
      headers: { 'x-forwarded-for': uniqueClientIp() },
      data: { name: 'Other User', email: otherEmail, password: TEST_PASSWORD },
    });
    expect(response.status()).toBe(201);

    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Private Draft');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');
    await saveWithRevokedToken(page);

    // A different account goes to the dashboard, not the first one's form.
    await logIn(page, otherEmail);
    await page.goto('/meal/new');
    await expect(page.getByLabel('Meal Name')).toHaveValue('');
    await expect(page.getByText(RESTORED)).toHaveCount(0);
    // Still kept for its owner.
    expect(await page.evaluate(() => sessionStorage.getItem('pendingMealDraft'))).toContain(
      account.user.id
    );
  });

  test('Logout discards the draft, so the next login lands on the dashboard', async ({
    signedInPage: page, account,
  }) => {
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Thrown Away');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');
    await saveWithRevokedToken(page);
    await logIn(page, account.email, /\/meal\/new$/);

    await page.getByRole('button', { name: 'Logout' }).click();
    await page.getByRole('button', { name: 'Discard and leave' }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(await page.evaluate(() => sessionStorage.getItem('pendingMealDraft'))).toBeNull();

    await logIn(page, account.email);
    await page.goto('/meal/new');
    await expect(page.getByLabel('Meal Name')).toHaveValue('');
    await expect(page.getByText(RESTORED)).toHaveCount(0);
  });

  test('Logout removes a draft that is still waiting', async ({
    signedInPage: page, account,
  }) => {
    await page.goto('/dashboard');
    await page.evaluate(({ owner }) => sessionStorage.setItem('pendingMealDraft', JSON.stringify({
      path: '/meal/new', owner, meal: { name: 'Waiting' },
    })), { owner: account.user.id });

    await page.getByRole('button', { name: 'Logout' }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(await page.evaluate(() => sessionStorage.getItem('pendingMealDraft'))).toBeNull();

    await logIn(page, account.email);
  });

  test('a draft for a path outside /meal/ is not followed after login', async ({
    signedInPage: page, account,
  }) => {
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Tampered');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');
    await saveWithRevokedToken(page);
    await page.evaluate(({ owner }) => sessionStorage.setItem('pendingMealDraft', JSON.stringify({
      path: '/settings', owner, meal: { name: 'Tampered' },
    })), { owner: account.user.id });

    await logIn(page, account.email);
  });
});
