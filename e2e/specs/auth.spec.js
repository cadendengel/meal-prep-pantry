import {
  test, expect, uniqueEmail, uniqueClientIp, TEST_PASSWORD, fillAndSettle,
} from '../fixtures.js';

test.describe('authentication', () => {
  test('registers, lands on the dashboard, and survives a reload', async ({ page }) => {
    const email = uniqueEmail();

    await page.setExtraHTTPHeaders({ 'x-forwarded-for': uniqueClientIp() });
    await page.goto('/');
    await page.getByRole('button', { name: 'Create one' }).click();
    await fillAndSettle(page.getByLabel('Name'), 'New Person');
    await fillAndSettle(page.getByLabel('Email'), email);
    await fillAndSettle(page.getByLabel('Password'), TEST_PASSWORD);
    await page.getByRole('button', { name: 'Create Account' }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText('New Person')).toBeVisible();

    // The session must outlive a reload, which is what localStorage is for.
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText('New Person')).toBeVisible();
  });

  test('rejects a short password before calling the API', async ({ page }) => {
    await page.setExtraHTTPHeaders({ 'x-forwarded-for': uniqueClientIp() });
    await page.goto('/');
    await page.getByRole('button', { name: 'Create one' }).click();
    await fillAndSettle(page.getByLabel('Name'), 'Short Pass');
    await fillAndSettle(page.getByLabel('Email'), uniqueEmail());
    await fillAndSettle(page.getByLabel('Password'), '12345');
    await page.getByRole('button', { name: 'Create Account' }).click();

    await expect(page.getByText(/at least 6 characters/i)).toBeVisible();
    await expect(page).not.toHaveURL(/\/dashboard/);
  });

  test('validates the name at registration and stores it trimmed', async ({ api }) => {
    const register = (name, email) => api.post('/api/auth/register', {
      headers: { 'x-forwarded-for': uniqueClientIp() },
      data: { name, email, password: TEST_PASSWORD },
    });

    const rejected = [
      ['   ', 'Name is required'],
      ['\u0085\u0085\u0085', 'Name is required'],
      ['a'.repeat(101), 'Name must be 100 characters or fewer'],
      ['\u{1F600}'.repeat(101), 'Name must be 100 characters or fewer'],
    ];
    for (const [name, error] of rejected) {
      const email = uniqueEmail();
      const response = await register(name, email);
      expect(response.status()).toBe(400);
      expect((await response.json()).error).toBe(error);

      const login = await api.post('/api/auth/login', {
        data: { email, password: TEST_PASSWORD },
      });
      expect(login.status(), 'no account may be created').toBe(401);
    }

    const accepted = await register('  Pat  ', uniqueEmail());
    expect(accepted.status()).toBe(201);
    expect((await accepted.json()).user.name).toBe('Pat');

    const nextLine = await register('\u0085Pat\u0085', uniqueEmail());
    expect(nextLine.status()).toBe(201);
    expect((await nextLine.json()).user.name).toBe('Pat');

    const wrapped100 = await register(`\u0085${'a'.repeat(100)}\u0085`, uniqueEmail());
    expect(wrapped100.status()).toBe(201);
    expect((await wrapped100.json()).user.name).toBe('a'.repeat(100));

    // 100 characters, 101 UTF-16 units: U+20BB7 counts as one character.
    const astral100 = `\u{20BB7}${'a'.repeat(99)}`;
    const astral = await register(astral100, uniqueEmail());
    expect(astral.status()).toBe(201);
    expect((await astral.json()).user.name).toBe(astral100);
  });

  test('refuses a duplicate email', async ({ page, account }) => {
    await page.setExtraHTTPHeaders({ 'x-forwarded-for': uniqueClientIp() });
    await page.goto('/');
    await page.getByRole('button', { name: 'Create one' }).click();
    await fillAndSettle(page.getByLabel('Name'), 'Impostor');
    await fillAndSettle(page.getByLabel('Email'), account.email);
    await fillAndSettle(page.getByLabel('Password'), TEST_PASSWORD);
    await page.getByRole('button', { name: 'Create Account' }).click();

    await expect(page.getByText(/already exists/i)).toBeVisible();
  });

  test('shows the limit message on the sign-up form after 10 attempts from one address', async ({
    page, api,
  }) => {
    // One fixed address for the whole test, fresh per run so a retry does
    // not start with it already used up.
    const ip = uniqueClientIp();
    for (let i = 0; i < 10; i += 1) {
      const response = await api.post('/api/auth/register', {
        headers: { 'x-forwarded-for': ip },
        data: { name: 'Limit', email: uniqueEmail(), password: TEST_PASSWORD },
      });
      expect(response.status(), 'the first 10 attempts are allowed').toBe(201);
    }

    await page.setExtraHTTPHeaders({ 'x-forwarded-for': ip });
    await page.goto('/');
    await page.getByRole('button', { name: 'Create one' }).click();
    await fillAndSettle(page.getByLabel('Name'), 'Eleventh');
    await fillAndSettle(page.getByLabel('Email'), uniqueEmail());
    await fillAndSettle(page.getByLabel('Password'), TEST_PASSWORD);
    await page.getByRole('button', { name: 'Create Account' }).click();

    await expect(page.getByText('Too many sign-up attempts. Please try again later.')).toBeVisible();
    await expect(page).not.toHaveURL(/\/dashboard/);
    await expect(page.getByRole('button', { name: 'Create Account' })).toBeVisible();
  });

  test('logs in regardless of case', async ({ page, account }) => {
    await page.goto('/');
    // Plain fill: an <input type="email"> strips surrounding whitespace by
    // specification, so a settled value could never match one that has it.
    // That also means the trimming cannot be exercised from here. The API
    // handles it, and lib/__tests__ covers that.
    await page.getByLabel('Email').fill(`  ${account.email.toUpperCase()}  `);
    await fillAndSettle(page.getByLabel('Password'), TEST_PASSWORD);
    await page.getByRole('button', { name: 'Login', exact: true }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('reports a wrong password without revealing whether the account exists', async ({
    page, account,
  }) => {
    await page.goto('/');
    await fillAndSettle(page.getByLabel('Email'), account.email);
    await fillAndSettle(page.getByLabel('Password'), 'definitely-wrong');
    await page.getByRole('button', { name: 'Login', exact: true }).click();

    await expect(page.getByText('Invalid email or password')).toBeVisible();
  });

  test('logs out and blocks the protected routes afterwards', async ({ signedInPage: page }) => {
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'Logout' }).click();
    await expect(page).toHaveURL(/\/$/);

    for (const route of ['/dashboard', '/pantry', '/shopping-list', '/settings', '/meal/new']) {
      await page.goto(route);
      await expect(page, `${route} must redirect when signed out`).toHaveURL(/\/$/);
    }
  });

  test('recovers from a rejected token instead of showing a dead error', async ({
    signedInPage: page,
  }) => {
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'My Meals' })).toBeVisible();

    // Simulate an expired session: the token is present but the server
    // refuses it.
    await page.evaluate(() => localStorage.setItem('token', 'not-a-valid-token'));
    await page.reload();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText(/session has expired/i)).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  });

  test('survives corrupt stored user data', async ({ signedInPage: page }) => {
    await page.evaluate(() => localStorage.setItem('user', '{not json'));
    await page.goto('/dashboard');

    // It must fall back to signed out, not render a blank page.
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'Login' })).toBeVisible();
  });

  test('offers the forgot-password flow and answers generically', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: /Forgot your password/i }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    // The address changes before the new screen renders, and the login
    // screen has an Email field too, so wait for this screen.
    await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();

    await fillAndSettle(page.getByLabel('Email'), 'nobody-at-all@example.invalid');
    await page.getByRole('button', { name: /Send reset link/i }).click();

    // The same wording regardless of whether the account exists, so the
    // page cannot be used to discover registered addresses.
    await expect(page.getByText(/if that email address has an account/i)).toBeVisible();
  });

  test('refuses a reset link that carries no token', async ({ page }) => {
    await page.goto('/reset-password');
    await expect(page.getByText(/missing its token/i)).toBeVisible();
  });
});
