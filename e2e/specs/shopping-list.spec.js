import { test, expect, seedMeal, seedPantryItem } from '../fixtures.js';

/** Build one ingredient for a seeded meal. */
function ingredient(overrides) {
  return {
    id: `ing-${Math.random().toString(36).slice(2)}`,
    name: 'Thing',
    servingSizeQuantity: 100,
    servingSizeUnit: 'g',
    servingsPerContainer: 10,
    caloriesPerServing: 100,
    proteinPerServing: 10,
    carbsPerServing: 10,
    fatPerServing: 1,
    price: 5,
    servingsUsed: 1,
    productUrl: '',
    ...overrides,
  };
}

test.describe('shopping list', () => {
  test('shows nothing until a meal is chosen', async ({ signedInPage: page, api, account }) => {
    await seedMeal(api, account.token, { name: 'Some Meal' });
    await page.goto('/shopping-list');

    await expect(page.getByText('Select a meal above to build the list')).toBeVisible();
  });

  test('groups by store and keeps unlinked items separate', async ({
    signedInPage: page, api, account,
  }) => {
    await seedMeal(api, account.token, {
      name: 'Store Grouping Meal',
      ingredients: [
        ingredient({ name: 'HEB Rice', productUrl: 'https://www.heb.com/rice' }),
        ingredient({ name: 'Amazon Salt', productUrl: 'https://www.amazon.com/salt' }),
        ingredient({ name: 'Unlinked Herbs', productUrl: '' }),
      ],
    });

    await page.goto('/shopping-list');
    await page.getByRole('checkbox').first().check();

    await expect(page.getByRole('heading', { name: 'H-E-B' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Amazon' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Other \/ no link/ })).toBeVisible();

    // The unlinked bucket sorts last.
    const headings = await page.locator('main section.form-section h3').allInnerTexts();
    expect(headings[headings.length - 1]).toMatch(/Other \/ no link/);
  });

  test('combines the same ingredient across meals and converts units', async ({
    signedInPage: page, api, account,
  }) => {
    await seedMeal(api, account.token, {
      name: 'Meal One',
      ingredients: [ingredient({
        name: 'Shared Oats', servingSizeQuantity: 100, servingSizeUnit: 'g', servingsUsed: 3,
        productUrl: 'https://www.heb.com/oats',
      })],
    });
    await seedMeal(api, account.token, {
      name: 'Meal Two',
      ingredients: [ingredient({
        name: 'Shared Oats', servingSizeQuantity: 200, servingSizeUnit: 'g', servingsUsed: 1,
        productUrl: 'https://www.heb.com/oats',
      })],
    });

    await page.goto('/shopping-list');
    // .all() takes an immediate snapshot and does not auto-wait, so the
    // list must be known to have rendered before iterating it.
    const boxes = page.locator('.picker-list input[type="checkbox"]');
    await expect(boxes).toHaveCount(2);
    for (const box of await boxes.all()) {
      await box.check();
    }

    // 300 g plus 200 g is one line of 500 g, not two lines.
    const row = page.locator('.shopping-item', { hasText: 'Shared Oats' });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('500 g');
    await expect(row).toContainText('Meal One');
    await expect(row).toContainText('Meal Two');
  });

  test('reports a metric total in metric units', async ({ signedInPage: page, api, account }) => {
    await seedMeal(api, account.token, {
      name: 'Metric Meal',
      ingredients: [ingredient({
        name: 'Metric Flour', servingSizeQuantity: 250, servingSizeUnit: 'g', servingsUsed: 1,
      })],
    });

    await page.goto('/shopping-list');
    await page.getByRole('checkbox').first().check();

    // 250 g must not come back as 8.82 oz.
    await expect(page.locator('.shopping-item', { hasText: 'Metric Flour' })).toContainText('250 g');
  });

  test('prorates cost by the fraction of each container used', async ({
    signedInPage: page, api, account,
  }) => {
    await seedMeal(api, account.token, {
      name: 'Cost Meal',
      ingredients: [ingredient({
        name: 'Costly Thing', price: 10, servingsPerContainer: 4, servingsUsed: 1,
      })],
    });

    await page.goto('/shopping-list');
    await page.getByRole('checkbox').first().check();

    // One of four servings of a $10 container is $2.50.
    await expect(page.locator('.shopping-item', { hasText: 'Costly Thing' })).toContainText('$2.50');
    await expect(page.locator('.macro-totals')).toContainText('$2.50');
  });

  test('ticks an item off without removing it', async ({ signedInPage: page, api, account }) => {
    await seedMeal(api, account.token, { name: 'Tickable' });
    await page.goto('/shopping-list');
    await page.getByRole('checkbox').first().check();

    const item = page.locator('.shopping-item').first();
    await item.getByRole('checkbox').check();
    await expect(item).toHaveClass(/checked/);
    await expect(item).toBeVisible();
  });

  test('the API refuses to store an unsafe product URL', async ({ api, account }) => {
    const response = await api.post('/api/meals', {
      headers: { authorization: `Bearer ${account.token}` },
      data: {
        name: 'Unsafe Meal',
        servingsPerMeal: 1,
        ingredients: [ingredient({ name: 'XSS', productUrl: 'javascript:alert(1)' })],
      },
    });
    expect(response.status()).toBe(400);
    expect((await response.json()).error).toMatch(/Invalid URL/i);
  });

  test('never renders a javascript: link, even from stored data', async ({
    signedInPage: page, api, account,
  }) => {
    await seedMeal(api, account.token, {
      name: 'Legacy Link Meal',
      ingredients: [
        ingredient({ name: 'Safe Link', productUrl: 'https://www.heb.com/safe' }),
        ingredient({ name: 'Legacy Unsafe', productUrl: '' }),
      ],
    });

    // The API rejects an unsafe URL, so it cannot be planted through the
    // front door. A record predating that validation still could exist,
    // which is what the render-time guard defends against. The response is
    // rewritten on the way in to reproduce exactly that.
    await page.route('**/api/meals', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const response = await route.fetch();
      const body = await response.json();
      for (const meal of body.meals || []) {
        for (const ing of meal.ingredients || []) {
          if (ing.name === 'Legacy Unsafe') ing.productUrl = 'javascript:alert(1)';
        }
      }
      await route.fulfill({ response, json: body });
    });

    await page.goto('/shopping-list');
    await page.getByRole('checkbox').first().check();

    await expect(page.locator('.shopping-item', { hasText: 'Safe Link' })
      .getByRole('link', { name: 'Open' })).toBeVisible();
    await expect(page.locator('.shopping-item', { hasText: 'Legacy Unsafe' })
      .getByRole('link', { name: 'Open' })).toHaveCount(0);

    expect(await page.locator('a[href^="javascript:"]').count()).toBe(0);
  });
});

/**
 * Seed Meal One (Flour, 2 x 100 g) and Meal Two (Flour, 1 x 1 cup), each
 * with its own density (undefined leaves the field off).
 */
async function seedFlourMeals(api, token, densityOne, densityTwo) {
  const flour = (overrides, density) => ingredient({
    name: 'Flour', ...overrides, ...(density === undefined ? {} : { density }),
  });
  // The meal list comes back newest first, so Meal Two is seeded first to
  // put Meal One (the grams) first and read '200 g + 1 cup'.
  await seedMeal(api, token, {
    name: 'Meal Two',
    ingredients: [flour({ servingSizeQuantity: 1, servingSizeUnit: 'cup', servingsUsed: 1 }, densityTwo)],
  });
  await seedMeal(api, token, {
    name: 'Meal One',
    ingredients: [flour({ servingSizeQuantity: 100, servingSizeUnit: 'g', servingsUsed: 2 }, densityOne)],
  });
}

/** Open the shopping list and select every meal. */
async function selectAllMeals(page, count) {
  await page.goto('/shopping-list');
  const boxes = page.locator('.picker-list input[type="checkbox"]');
  await expect(boxes).toHaveCount(count);
  for (const box of await boxes.all()) {
    await box.check();
  }
}

test.describe('shopping list with densities', () => {
  test('grams in one meal and cups in another make one line', async ({
    signedInPage: page, api, account,
  }) => {
    await seedFlourMeals(api, account.token, 0.5, 0.5);
    await selectAllMeals(page, 2);

    // 200 g + 236.588 ml x 0.5 g/ml = 318.29 g.
    const row = page.locator('.shopping-item', { hasText: 'Flour' });
    await expect(row).toHaveCount(1);
    await expect(row.locator('.shopping-qty')).toHaveText(' — 318.29 g');
    await expect(row.locator('.density-note')).toHaveText(/converted using density/);
    await expect(row).toContainText('Meal One');
    await expect(row).toContainText('Meal Two');
  });

  test("one meal's density is enough", async ({ signedInPage: page, api, account }) => {
    await seedFlourMeals(api, account.token, undefined, 0.5);
    await selectAllMeals(page, 2);

    const row = page.locator('.shopping-item', { hasText: 'Flour' });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('318.29 g');
    await expect(row.locator('.density-note')).toHaveText(/converted using density/);
  });

  test('without a density grams and cups stay separate', async ({
    signedInPage: page, api, account,
  }) => {
    await seedFlourMeals(api, account.token, undefined, undefined);
    await selectAllMeals(page, 2);

    const row = page.locator('.shopping-item', { hasText: 'Flour' });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('200 g + 1 cup');
    await expect(row).not.toContainText('converted using density');
    await expect(row.locator('.density-note')).toHaveCount(0);
  });

  test('the downloaded list carries the marker', async ({ signedInPage: page, api, account }) => {
    await seedFlourMeals(api, account.token, 0.5, 0.5);
    await selectAllMeals(page, 2);
    await expect(page.locator('.shopping-item', { hasText: 'Flour' })).toContainText('318.29 g');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download list' }).click();
    const download = await downloadPromise;

    const stream = await download.createReadStream();
    const content = await new Promise((resolve, reject) => {
      let text = '';
      stream.on('data', (c) => { text += c; });
      stream.on('end', () => resolve(text));
      stream.on('error', reject);
    });

    expect(content.split('\n')).toContain('- Flour — 318.29 g (converted using density) ($1.50)');
    expect(content).toContain('- Flour — 318.29 g (converted using density)');
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('the marked row fits without scrolling sideways', async ({
      signedInPage: page, api, account,
    }) => {
      await seedFlourMeals(api, account.token, 0.5, 0.5);
      await selectAllMeals(page, 2);

      const row = page.locator('.shopping-item', { hasText: 'Flour' });
      await expect(row).toContainText('318.29 g');
      const note = row.locator('.density-note');
      // Centre it, so it does not sit on the bottom edge of the viewport.
      await note.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await expect(note).toBeInViewport({ ratio: 1 });

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBe(overflow.innerWidth);
    });
  });
});

test.describe('shopping list that failed to load', () => {
  /**
   * Make the meals answer 500 while `meals.down` is set. While `meals.held` is
   * a promise, the answer waits for it.
   */
  async function breakMeals(page) {
    const meals = { down: true, held: null };
    await page.route('**/api/meals', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await meals.held;
      return meals.down
        ? route.fulfill({ status: 500, json: { error: 'E2E meals are down' } })
        : route.continue();
    });
    return meals;
  }

  const loadError = (page) => page.locator('main .error-message');
  const retry = (page) => page.getByRole('button', { name: 'Retry' });
  const toasts = (page) => page.locator('.toast-error');
  const emptyState = (page) => page.getByText('No meals yet. Create one first.');
  const failedLoad = (page) => page.waitForResponse(
    (r) => r.url().endsWith('/api/meals') && r.status() === 500
  );

  /** React.StrictMode asks for the meals twice in development; wait for both answers. */
  async function openShoppingList(page) {
    await page.goto('/shopping-list');
    await page.waitForLoadState('networkidle');
  }

  test('says so instead of claiming there are no meals, and Retry loads them', async ({
    signedInPage: page, api, account,
  }) => {
    await seedMeal(api, account.token, { name: 'Some Meal' });
    const meals = await breakMeals(page);
    await openShoppingList(page);

    await expect(loadError(page)).toHaveText('Could not load your meals.');
    await expect(toasts(page)).toContainText('E2E meals are down');
    await expect(toasts(page)).toHaveCount(1);
    await expect(emptyState(page)).toHaveCount(0);

    // Still down: the message and the button come back, with one toast.
    const again = failedLoad(page);
    await retry(page).click();
    await again;
    await expect(retry(page)).toBeVisible();
    await expect(loadError(page)).toBeVisible();
    await expect(toasts(page)).toHaveCount(1);

    meals.down = false;
    await retry(page).click();
    await expect(page.locator('.picker-name')).toHaveText('Some Meal');
    await expect(loadError(page)).toHaveCount(0);
    await expect(retry(page)).toHaveCount(0);
    await expect(toasts(page)).toHaveCount(0);
  });

  test('Retry on an account with no meals shows the empty state', async ({ signedInPage: page }) => {
    const meals = await breakMeals(page);
    await openShoppingList(page);

    meals.down = false;
    await retry(page).click();

    await expect(emptyState(page)).toBeVisible();
    await expect(loadError(page)).toHaveCount(0);
    await expect(toasts(page)).toHaveCount(0);
  });

  test('leaving takes the error toast along, even for a load still waiting', async ({
    signedInPage: page,
  }) => {
    const meals = await breakMeals(page);
    await openShoppingList(page);
    await expect(toasts(page)).toHaveCount(1);

    const goTo = (name) => page.getByRole('link', { name, exact: true }).click();
    await goTo('Items');
    await expect(page).toHaveURL(/\/items$/);
    await expect(toasts(page)).toHaveCount(0);

    await goTo('Shopping List');
    await expect(retry(page)).toBeVisible();
    await expect(toasts(page)).toHaveCount(1);

    // A load that fails after the user has left leaves no toast behind.
    let release;
    meals.held = new Promise((resolve) => { release = resolve; });
    await retry(page).click();
    await expect(page.getByText('Loading meals...')).toBeVisible();
    await goTo('Items');
    await expect(page).toHaveURL(/\/items$/);
    const failed = failedLoad(page);
    release();
    await failed;
    // Long enough for the page to handle the answer; a count that retries would pass before it.
    await page.waitForTimeout(500);
    expect(await toasts(page).count()).toBe(0);
  });
});

/** Read a Playwright download as text. */
async function readDownload(download) {
  const stream = await download.createReadStream();
  return new Promise((resolve, reject) => {
    let text = '';
    stream.on('data', (c) => { text += c; });
    stream.on('end', () => resolve(text));
    stream.on('error', reject);
  });
}

/**
 * Seed item Oats (H-E-B, $4.00 for 10 x 40 g) with backup Oats B (Kroger,
 * $3.00 for 10 x 40 g), and two meals using Oats for 2 and 1 servings.
 */
async function seedOatsMeals(api, token) {
  const item = (overrides) => seedPantryItem(api, token, {
    barcode: '', servingSizeQuantity: 40, servingSizeUnit: 'g', servingsPerContainer: 10, ...overrides,
  });
  const oats = await item({ name: 'Oats', price: 4, productUrl: 'https://www.heb.com/oats' });
  const oatsB = await item({ name: 'Oats B', price: 3, productUrl: 'https://www.kroger.com/oats-b' });
  const row = (servingsUsed) => ingredient({
    name: 'Oats', servingSizeQuantity: 40, servingSizeUnit: 'g', servingsPerContainer: 10, price: 4,
    productUrl: 'https://www.heb.com/oats', servingsUsed, itemId: oats.id, backupItemIds: [oatsB.id],
  });
  await seedMeal(api, token, { name: 'Oats Twice', ingredients: [row(2)] });
  await seedMeal(api, token, { name: 'Oats Once', ingredients: [row(1)] });
}

test.describe('shopping list with items and backups', () => {
  test('combines rows of one item into one line', async ({ signedInPage: page, api, account }) => {
    await seedOatsMeals(api, account.token);
    await selectAllMeals(page, 2);

    const row = page.locator('.shopping-item', { hasText: 'Oats' });
    await expect(row).toHaveCount(1);
    await expect(row.locator('.shopping-qty')).toHaveText(' — 120 g');
    await expect(row).toContainText('$1.20');
    await expect(row.getByLabel('Buy instead')).toHaveValue('');
    await expect(row.getByLabel('Buy instead').locator('option:checked')).toHaveText('Primary: Oats');
  });

  test('swapping a line moves it to the backup and changes the total and download', async ({
    signedInPage: page, api, account,
  }) => {
    await seedOatsMeals(api, account.token);
    await selectAllMeals(page, 2);
    await expect(page.locator('.macro-totals')).toContainText('$1.20');

    await page.locator('.shopping-item', { hasText: 'Oats' }).getByLabel('Buy instead')
      .selectOption({ label: 'Oats B' });

    const kroger = page.locator('section.form-section', { has: page.getByRole('heading', { name: 'Kroger' }) });
    const row = kroger.locator('.shopping-item');
    await expect(row).toHaveCount(1);
    await expect(row.locator('.picker-name')).toContainText('Oats B');
    await expect(row.locator('.swap-note')).toHaveText(' · swapped from Oats');
    await expect(row.locator('.shopping-qty')).toHaveText(' — 120 g');
    await expect(row).toContainText('$0.90');
    await expect(row.getByRole('link', { name: 'Open' })).toHaveAttribute('href', 'https://www.kroger.com/oats-b');
    await expect(page.getByRole('heading', { name: 'H-E-B' })).toHaveCount(0);
    // $1.20 less the $0.30 saved.
    await expect(page.locator('.macro-totals')).toContainText('$0.90');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download list' }).click();
    const lines = (await readDownload(await downloadPromise)).split('\n');
    expect(lines).toContain('## Kroger');
    expect(lines).toContain('- Oats B (swapped from Oats) — 120 g ($0.90)');
    expect(lines.some((l) => l.startsWith('- Oats —'))).toBe(false);
    expect(lines).not.toContain('## H-E-B');
    expect(lines).toContain('Estimated total: $0.90');

    // Back to the primary.
    await page.locator('.shopping-item', { hasText: 'Oats B' }).getByLabel('Buy instead')
      .selectOption({ label: 'Primary: Oats' });
    await expect(page.getByRole('heading', { name: 'H-E-B' })).toBeVisible();
    await expect(page.locator('.macro-totals')).toContainText('$1.20');
  });

  test('a reload returns every line to its primary', async ({ signedInPage: page, api, account }) => {
    await seedOatsMeals(api, account.token);
    await selectAllMeals(page, 2);
    await page.locator('.shopping-item', { hasText: 'Oats' }).getByLabel('Buy instead')
      .selectOption({ label: 'Oats B' });
    await expect(page.locator('.swap-note')).toBeVisible();

    await page.reload();
    await selectAllMeals(page, 2);
    const row = page.locator('.shopping-item', { hasText: 'Oats' });
    await expect(row.locator('.picker-name')).toHaveText(/^Oats — 120 g/);
    await expect(row.locator('.swap-note')).toHaveCount(0);
    await expect(row.getByLabel('Buy instead').locator('option:checked')).toHaveText('Primary: Oats');
    await expect(page.getByRole('heading', { name: 'H-E-B' })).toBeVisible();
  });

  test('an old meal builds its lines without a Buy instead select', async ({
    signedInPage: page, api, account,
  }) => {
    await seedMeal(api, account.token, {
      name: 'Old Meal',
      ingredients: [
        ingredient({ name: 'Old Rice', servingsUsed: 2, productUrl: 'https://www.heb.com/rice' }),
        ingredient({ name: 'old rice ', servingsUsed: 1, productUrl: 'https://www.heb.com/rice' }),
      ],
    });
    await selectAllMeals(page, 1);

    const row = page.locator('.shopping-item', { hasText: 'Old Rice' });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('300 g');
    await expect(row).toContainText('$1.50');
    await expect(page.getByLabel('Buy instead')).toHaveCount(0);
  });

  test('a linked and an unlinked row with one name stay apart', async ({
    signedInPage: page, api, account,
  }) => {
    const rice = await seedPantryItem(api, account.token, {
      name: 'Rice', barcode: '', servingSizeQuantity: 100, servingSizeUnit: 'g', productUrl: '',
    });
    await seedMeal(api, account.token, {
      name: 'Linked Rice', ingredients: [ingredient({ name: 'Rice', itemId: rice.id })],
    });
    await seedMeal(api, account.token, { name: 'Plain Rice', ingredients: [ingredient({ name: 'Rice' })] });
    await selectAllMeals(page, 2);

    const rows = page.locator('.shopping-item', { hasText: 'Rice' });
    await expect(rows).toHaveCount(2);
    await rows.first().getByRole('checkbox').check();
    await expect(rows.first()).toHaveClass(/checked/);
    await expect(rows.nth(1)).not.toHaveClass(/checked/);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('a line with a Buy instead select fits without scrolling sideways', async ({
      signedInPage: page, api, account,
    }) => {
      await seedOatsMeals(api, account.token);
      await selectAllMeals(page, 2);
      const select = page.locator('.shopping-item', { hasText: 'Oats' }).getByLabel('Buy instead');
      await select.selectOption({ label: 'Oats B' });
      await expect(page.locator('.swap-note')).toBeVisible();

      await select.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await expect(select).toBeInViewport({ ratio: 1 });
      // innerWidth widens with overflowing content under phone emulation.
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth).toBe(overflow.clientWidth);
    });
  });
});
