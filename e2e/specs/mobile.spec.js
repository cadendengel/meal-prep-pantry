import {
  test, expect, seedMeal, seedPantryItem, fillAndSettle,
} from '../fixtures.js';

/**
 * Narrow-screen behaviour. Runs under the "mobile" project, at iPhone size.
 *
 * Scanning a label happens in a kitchen or a shop, on a phone, so this is
 * not a secondary case. The nine-column ingredient table cannot fit, and
 * used to overflow the viewport.
 */
test.describe('mobile layout', () => {
  test('replaces the ingredient table with cards', async ({ signedInPage: page, api, account }) => {
    const meal = await seedMeal(api, account.token, { name: 'Mobile Meal' });
    await page.goto(`/meal/${meal.id}`);

    await expect(page.locator('.ingredients-table')).toBeHidden();
    await expect(page.locator('.ingredient-cards')).toBeVisible();
    await expect(page.locator('.ingredient-card').first()).toContainText('E2E Peanut Butter');
  });

  test('never scrolls sideways', async ({ signedInPage: page, api, account }) => {
    // The longest store the API accepts, with nothing to break at.
    const store = 'S'.repeat(60);
    const item = await seedPantryItem(api, account.token, { store });
    const meal = await seedMeal(api, account.token, {
      name: 'Overflow Check', ingredients: [{ id: 'r1', name: 'Rice', servingsUsed: 1, store }],
    });

    for (const route of ['/dashboard', '/items', `/items?edit=${item.id}`, `/items/${item.id}`, '/shopping-list', '/settings', `/meal/${meal.id}`, '/meal/new']) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');

      if (route === '/meal/new') {
        // MealForm opens a newly added row by itself, so no expand click is needed.
        await page.getByRole('button', { name: '+ Add Ingredient' }).click();
        await expect(page.locator('.ingredient-details').first()).toBeVisible();
        await fillAndSettle(page.getByLabel('Store', { exact: true }), store);
      }

      if (route.startsWith('/items?edit')) await expect(page.locator('#pantry-store')).toHaveValue(store);
      if (route === '/shopping-list') {
        await page.getByRole('checkbox').first().check();
        await expect(page.getByRole('heading', { name: store })).toBeVisible();
      }

      // Compare with clientWidth, not window.innerWidth: in phone emulation
      // innerWidth widens with overflowing content, so the check could never fail.
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(
        overflow.scrollWidth,
        `${route} overflows: ${overflow.scrollWidth} > ${overflow.clientWidth}`
      ).toBeLessThanOrEqual(overflow.clientWidth + 1);
    }
  });

  test('fits the Items list with its sort control on a phone', async ({ signedInPage: page, api, account }) => {
    for (const name of ['Apple', 'banana', 'Cherry']) {
      await seedPantryItem(api, account.token, { name });
    }
    await page.goto('/items');
    await expect(page.locator('.meal-card')).toHaveCount(3);
    await expect(page.locator('#items-sort')).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth, `/items overflows: ${overflow.scrollWidth} > ${overflow.clientWidth}`)
      .toBeLessThanOrEqual(overflow.clientWidth + 1);
  });

  test('wraps an item name that is one long word on a phone', async ({ signedInPage: page, api, account }) => {
    // One 36-character word: without overflow-wrap the card grew past 390 px (QA, FAC-507).
    for (const name of ['Rindfleischetikettierungsüberwachung', 'banana', 'Cherry']) {
      await seedPantryItem(api, account.token, { name });
    }
    await page.goto('/items');
    await expect(page.locator('.meal-card')).toHaveCount(3);

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth, `/items overflows: ${overflow.scrollWidth} > ${overflow.clientWidth}`)
      .toBeLessThanOrEqual(overflow.clientWidth + 1);
  });

  test('collapses the navigation behind a toggle', async ({ signedInPage: page }) => {
    await page.goto('/dashboard');

    const toggle = page.locator('.nav-toggle');
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');

    const itemsLink = page.getByRole('link', { name: 'Items', exact: true });
    await expect(itemsLink).toBeHidden();

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(itemsLink).toBeVisible();

    await itemsLink.click();
    await expect(page).toHaveURL(/\/items$/);
  });

  test('still saves a meal on a phone', async ({ signedInPage: page, api, account }) => {
    await seedPantryItem(api, account.token);
    await page.goto('/meal/new');

    await fillAndSettle(page.getByLabel('Meal Name'), 'Phone Meal');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');
    await page.getByRole('button', { name: 'Add items' }).click();
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: /Add 1 to meal/ }).click();
    await fillAndSettle(page.getByLabel('Amount used (g)'), '45');

    const save = page.waitForResponse(
      (r) => r.url().includes('/api/meals') && r.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Save Meal' }).click();
    expect((await save).status()).toBe(201);
  });
});
