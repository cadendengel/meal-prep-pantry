import crypto from 'node:crypto';
import process from 'node:process';
import { MongoClient } from 'mongodb';
import {
  test as base, expect, uniqueClientIp, TEST_PASSWORD, fillAndSettle,
} from '../fixtures.js';

/**
 * Finishing a password reset on /reset-password.
 *
 * The real token cannot be read back: the database stores only its SHA-256
 * hash and the mail is only logged. So each test asks for a link through
 * /forgot-password and then swaps the hash on the record that request made
 * for the hash of a token the test knows.
 */

const NEW_PASSWORD = 'e2e-new-password-456';
const REFUSED = 'This reset link is invalid or has expired.';
const TOO_SHORT = 'Password must be at least 6 characters.';
const MISMATCH = 'The two passwords do not match.';

const test = base.extend({
  /** The passwordResets collection of the run's in-memory database. */
  resets: async ({}, use) => {
    const client = new MongoClient(process.env.MONGODB_URI);
    try {
      await client.connect();
      const db = client.db(process.env.MONGODB_DB?.trim() || 'mealprep');
      await use(db.collection('passwordResets'));
    } finally {
      await client.close();
    }
  },
});

// Reset requests and logins are limited per client IP, and the whole suite
// shares one database.
test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': uniqueClientIp() });
});

const newToken = () => crypto.randomBytes(32).toString('base64url');

/**
 * Ask for a reset link on /forgot-password and make its token known.
 *
 * @param {import('@playwright/test').Page} page
 * @param {import('mongodb').Collection} resets
 * @param {{email: string, user: {id: string}}} account
 * @returns {Promise<string>} A token that the account's reset record accepts
 */
async function requestKnownToken(page, resets, account) {
  await page.goto('/forgot-password');
  await fillAndSettle(page.getByLabel('Email'), account.email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText(/if that email address has an account/i)).toBeVisible();

  // The server answers first and writes the record afterwards.
  const userId = account.user.id;
  await expect.poll(() => resets.countDocuments({ userId })).toBe(1);

  const token = newToken();
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const { matchedCount } = await resets.updateOne({ userId }, { $set: { tokenHash } });
  expect(matchedCount).toBe(1);
  return token;
}

/**
 * Fill both password boxes and press 'Set new password'.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} password
 * @param {string} [confirm]
 */
async function submitNewPassword(page, password, confirm = password) {
  await fillAndSettle(page.getByLabel('New password'), password);
  await fillAndSettle(page.getByLabel('Confirm password'), confirm);
  await page.getByRole('button', { name: 'Set new password' }).click();
}

/** @param {import('@playwright/test').Page} page */
async function expectDashboard(page) {
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'My Meals' })).toBeVisible();
}

/**
 * Open a reset link that must not work, submit it and check the refusal.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} token
 */
async function expectRefused(page, token) {
  const visited = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) visited.push(new URL(frame.url()).pathname);
  });

  await page.goto(`/reset-password?token=${token}`);
  await submitNewPassword(page, NEW_PASSWORD);

  await expect(page.getByText(REFUSED)).toBeVisible();
  await expect(page.getByLabel('New password')).toBeVisible();
  await expect(page.getByLabel('Confirm password')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Set new password' })).toBeEnabled();
  await expect(page).toHaveURL(`/reset-password?token=${token}`);
  expect(visited).not.toContain('/dashboard');

  // clientWidth, not innerWidth: see mobile.spec.js.
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1);
}

test.describe('finishing a password reset', () => {
  test('signs in, and only the new password works afterwards', async ({
    page, resets, account,
  }) => {
    const token = await requestKnownToken(page, resets, account);

    await page.goto(`/reset-password?token=${token}`);
    await submitNewPassword(page, NEW_PASSWORD);
    await expectDashboard(page);

    await page.reload();
    await expectDashboard(page);

    await page.getByRole('button', { name: 'Logout' }).click();
    await expect(page.getByRole('heading', { name: 'Login' })).toBeVisible();

    await fillAndSettle(page.getByLabel('Email'), account.email);
    await fillAndSettle(page.getByLabel('Password'), TEST_PASSWORD);
    await page.getByRole('button', { name: 'Login', exact: true }).click();
    await expect(page.getByText('Invalid email or password')).toBeVisible();

    await fillAndSettle(page.getByLabel('Password'), NEW_PASSWORD);
    await page.getByRole('button', { name: 'Login', exact: true }).click();
    await expectDashboard(page);
  });

  test('catches short and mismatched passwords before any request', async ({
    page, resets, account,
  }) => {
    const token = await requestKnownToken(page, resets, account);
    const sent = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/auth/reset-password') sent.push(request);
    });

    await page.goto(`/reset-password?token=${token}`);
    await submitNewPassword(page, '12345');
    await expect(page.getByText(TOO_SHORT)).toBeVisible();
    expect(sent).toHaveLength(0);

    await submitNewPassword(page, NEW_PASSWORD, `${NEW_PASSWORD}-typo`);
    await expect(page.getByText(MISMATCH)).toBeVisible();
    expect(sent).toHaveLength(0);

    await submitNewPassword(page, NEW_PASSWORD);
    await expectDashboard(page);
    // Only the corrected submit reached the server.
    expect(sent).toHaveLength(1);
  });
});

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test.describe(`a refused reset link at ${viewport.width} px`, () => {
    test.use({ viewport });

    test('a made-up token is refused', async ({ page }) => {
      await expectRefused(page, newToken());
    });

    test('an expired link is refused', async ({ page, resets, account }) => {
      const token = await requestKnownToken(page, resets, account);
      const { matchedCount } = await resets.updateOne(
        { userId: account.user.id },
        { $set: { expiresAt: new Date(Date.now() - 60000) } }
      );
      expect(matchedCount).toBe(1);

      await expectRefused(page, token);
    });

    test('a link that was already used is refused', async ({
      page, api, resets, account,
    }) => {
      const token = await requestKnownToken(page, resets, account);
      // Used once through the API, so this page stays signed out.
      const first = await api.post('/api/auth/reset-password', {
        data: { token, password: NEW_PASSWORD },
      });
      expect(first.status(), 'the first use is accepted').toBe(200);

      await expectRefused(page, token);
    });
  });
}
