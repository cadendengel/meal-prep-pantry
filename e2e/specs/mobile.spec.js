import {
  test, expect, seedMeal, seedPantryItem, fillAndSettle, openItems,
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

  // Whether a tap would reach Retry at its top, middle and bottom, scrolled to the end of the page.
  const retryIsClear = (page) => page.getByRole('button', { name: 'Retry' }).evaluate((button) => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const box = button.getBoundingClientRect();
    return [box.top + 2, box.top + box.height / 2, box.bottom - 2].every(
      (y) => [box.left + 6, box.left + box.width / 2, box.right - 6].every(
        (x) => button.contains(document.elementFromPoint(x, y))
      )
    );
  });

  test('keeps Retry clear of the error toasts after repeated failed loads', async ({ signedInPage: page }) => {
    let down = true;
    // Long enough to wrap, so the toast is as tall as a real one gets.
    const error = 'E2E list is down. Check your connection, wait a moment and then try again.';
    await page.route('**/api/ingredients', (route) => (
      down && route.request().method() === 'GET'
        ? route.fulfill({ status: 500, json: { error } })
        : route.continue()
    ));
    const retry = page.getByRole('button', { name: 'Retry' });
    const toasts = page.locator('.toast-error');
    const failedLoad = () => page.waitForResponse((r) => r.url().endsWith('/api/ingredients') && r.status() === 500);

    await openItems(page);
    for (const [width, height] of [[390, 844], [390, 780], [360, 780]]) {
      await page.setViewportSize({ width, height });
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const failed = failedLoad();
        await retry.click();
        await failed;
        await expect(retry).toBeVisible();
        await expect(toasts).toHaveCount(1);
        expect(await retryIsClear(page), `Retry is covered at ${width}x${height}`).toBe(true);
      }
    }

    // Adding an item loads the list again too, and fails the same way.
    await fillAndSettle(page.locator('#pantry-name'), 'Oats');
    const failed = failedLoad();
    await page.getByRole('button', { name: 'Add item', exact: true }).click();
    await failed;
    await expect(page.getByRole('button', { name: 'Add item', exact: true })).toBeEnabled();
    await expect(toasts).toHaveCount(1);
    expect(await retryIsClear(page), 'Retry is covered after a failed add').toBe(true);

    down = false;
    await retry.click();
    await expect(page.getByRole('heading', { name: 'Your items (0)' })).toBeVisible();
    await expect(toasts).toHaveCount(0);
  });

  test('keeps Retry clear of the error toasts after leaving and coming back', async ({ signedInPage: page }) => {
    let held = null;
    const error = 'E2E list is down. Check your connection, wait a moment and then try again.';
    await page.route('**/api/ingredients', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await held;
      return route.fulfill({ status: 500, json: { error } });
    });
    const toasts = page.locator('.toast-error');
    const goTo = async (name) => {
      await page.locator('.nav-toggle').click();
      await page.getByRole('link', { name, exact: true }).click();
    };

    await openItems(page);
    for (const [width, height] of [[390, 844], [360, 780]]) {
      await page.setViewportSize({ width, height });
      for (let visit = 0; visit < 2; visit += 1) {
        await goTo('Meals');
        await expect(page).toHaveURL(/\/dashboard$/);
        await expect(toasts).toHaveCount(0);
        await goTo('Items');
        await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
        await expect(toasts).toHaveCount(1);
        expect(await retryIsClear(page), `Retry is covered at ${width}x${height}`).toBe(true);
      }
    }

    // A load that fails after the user has left leaves no toast behind.
    let release;
    held = new Promise((resolve) => { release = resolve; });
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByText('Loading items...')).toBeVisible();
    await goTo('Meals');
    await expect(page).toHaveURL(/\/dashboard$/);
    const failed = page.waitForResponse((r) => r.url().endsWith('/api/ingredients') && r.status() === 500);
    release();
    await failed;
    // Long enough for the page to handle the answer; a count that retries would pass before it.
    await page.waitForTimeout(500);
    expect(await toasts.count()).toBe(0);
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

  test('keeps the Shopping List Retry clear of the error toast', async ({ signedInPage: page }) => {
    // Long enough to wrap, so the toast is as tall as a real one gets.
    const error = 'E2E meals are down. Check your connection, wait a moment and then try again.';
    await page.route('**/api/meals', (route) => route.fulfill({ status: 500, json: { error } }));
    const retry = page.getByRole('button', { name: 'Retry' });
    const toasts = page.locator('.toast-error');
    // Whether a tap would reach Retry at its top, middle and bottom, scrolled to the end of the page.
    const retryIsClear = () => retry.evaluate((button) => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const box = button.getBoundingClientRect();
      return [box.top + 2, box.top + box.height / 2, box.bottom - 2].every(
        (y) => [box.left + 6, box.left + box.width / 2, box.right - 6].every(
          (x) => button.contains(document.elementFromPoint(x, y))
        )
      );
    });

    await page.goto('/shopping-list');
    await page.waitForLoadState('networkidle');
    // The page is short, so only a short screen puts the toast over Retry.
    for (const [width, height] of [[390, 844], [320, 568], [390, 500]]) {
      await page.setViewportSize({ width, height });
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const failed = page.waitForResponse((r) => r.url().endsWith('/api/meals') && r.status() === 500);
        await retry.click();
        await failed;
        await expect(retry).toBeVisible();
        await expect(toasts).toHaveCount(1);
        expect(await retryIsClear(), `Retry is covered at ${width}x${height}`).toBe(true);
      }
    }
  });

  test('keeps the item picker Retry and Cancel clear of the error toast', async ({ signedInPage: page }) => {
    // Long enough to wrap, so the toast is as tall as a real one gets.
    const error = 'E2E list is down. Check your connection, wait a moment and then try again.';
    await page.route('**/api/ingredients', (route) => route.fulfill({ status: 500, json: { error } }));
    const dialog = page.getByRole('dialog', { name: 'Add items' });
    const retry = dialog.getByRole('button', { name: 'Retry' });
    // Whether a tap would reach the button at its top, middle and bottom.
    const isClear = (name) => dialog.getByRole('button', { name }).evaluate((button) => {
      const box = button.getBoundingClientRect();
      return [box.top + 2, box.top + box.height / 2, box.bottom - 2].every(
        (y) => [box.left + 6, box.left + box.width / 2, box.right - 6].every(
          (x) => button.contains(document.elementFromPoint(x, y))
        )
      );
    });

    await page.goto('/meal/new');
    await page.getByRole('button', { name: 'Add items' }).click();
    await expect(retry).toBeVisible();
    for (const [width, height] of [[390, 844], [390, 500], [360, 780], [320, 568]]) {
      await page.setViewportSize({ width, height });
      const failed = page.waitForResponse((r) => r.url().endsWith('/api/ingredients') && r.status() === 500);
      await retry.click();
      await failed;
      await expect(retry).toBeVisible();
      await expect(page.locator('.toast-error')).toHaveCount(1);
      for (const name of ['Retry', 'Cancel']) {
        expect(await isClear(name), `${name} is covered at ${width}x${height}`).toBe(true);
      }
    }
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
