import {
  test, expect, seedMeal, seedPantryItem, fillAndSettle,
} from '../fixtures.js';

/**
 * The store an item is bought at: typed in, or filled from its Product URL
 * while it is blank. Records without one take their store from the URL.
 */

const HEB_URL = 'https://www.heb.com/product-detail/x';
const WALMART_URL = 'https://www.walmart.com/ip/1';
const auth = (token) => ({ headers: { authorization: `Bearer ${token}` } });

/** One unlinked meal row, as meals saved before items were linked hold. */
function ingredient(overrides) {
  return {
    id: `ing-${overrides.name}`,
    servingSizeQuantity: 100, servingSizeUnit: 'g', servingsPerContainer: 10,
    caloriesPerServing: 100, proteinPerServing: 10, carbsPerServing: 10, fatPerServing: 1,
    price: 5, servingsUsed: 1, productUrl: '', ...overrides,
  };
}

/** A row linked to an item; the API returns the item's own values for it. */
const linkedRow = (item, extra = {}) => ingredient({ name: item.name, itemId: item.id, ...extra });

/**
 * The API writes store as '' now, so a record saved before the field existed
 * is made by dropping the field from every answer.
 */
async function dropStoreFromAnswers(page) {
  const strip = (value) => {
    if (Array.isArray(value)) return value.map(strip);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(
      Object.entries(value).filter(([key]) => key !== 'store').map(([key, v]) => [key, strip(v)])
    );
  };
  await page.route(/\/api\/(ingredients|meals|meal)\b/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    try {
      const response = await route.fetch();
      return await route.fulfill({ response, json: strip(await response.json()) });
    } catch {
      // The test went to another page while this request was in flight.
      return route.abort().catch(() => {});
    }
  });
}

const storeGroup = (page, store) => page.locator('section.form-section', {
  has: page.getByRole('heading', { name: store, exact: true }),
});

const itemValue = (row, label) => row.locator('.item-values dt', { hasText: label })
  .locator('xpath=following-sibling::dd[1]');

/** The Store column of the meal view, top to bottom. */
const storeCells = (page) => page.locator('.ingredients-table tbody tr td:nth-of-type(2)');

test.describe('store on an item', () => {
  test('an item saved with a store and no URL groups under that store (AC-1)', async ({
    signedInPage: page, api, account,
  }) => {
    await page.goto('/items');
    await fillAndSettle(page.locator('#pantry-name'), 'Bulk Rice');
    await fillAndSettle(page.locator('#pantry-store'), 'Costco');
    const post = page.waitForResponse((r) => r.url().includes('/api/ingredients') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Add item', exact: true }).click();
    const item = (await (await post).json()).ingredient;
    expect(item).toMatchObject({ name: 'Bulk Rice', store: 'Costco', productUrl: '' });

    await seedMeal(api, account.token, { name: 'Rice Bowl', ingredients: [linkedRow(item)] });
    await page.goto('/shopping-list');
    await page.getByRole('checkbox').first().check();

    await expect(storeGroup(page, 'Costco').locator('.shopping-item')).toContainText('Bulk Rice');
    await expect(page.getByRole('heading', { name: /Other \/ no link/ })).toHaveCount(0);
  });

  test('a Product URL fills a blank Store, typed key by key, and never replaces one (AC-2)', async ({
    signedInPage: page,
  }) => {
    await page.goto('/items');
    const url = page.locator('#pantry-productUrl');
    const store = page.locator('#pantry-store');

    // A half-typed address already names a store ('W', 'Heb'): nothing may stick.
    await url.pressSequentially(HEB_URL);
    await expect(store).toHaveValue('');
    await url.press('Tab');
    await expect(store).toHaveValue('H-E-B');

    await fillAndSettle(store, 'Costco');
    await url.fill('');
    await url.fill(HEB_URL);
    await url.press('Tab');
    await expect(store).toBeFocused();
    await expect(store).toHaveValue('Costco');
  });

  test('clicking Add item straight from the URL box saves the filled store', async ({ signedInPage: page }) => {
    await page.goto('/items');
    await fillAndSettle(page.locator('#pantry-name'), 'Oats');
    await fillAndSettle(page.locator('#pantry-productUrl'), HEB_URL);
    const post = page.waitForRequest((r) => r.url().includes('/api/ingredients') && r.method() === 'POST');
    await page.getByRole('button', { name: 'Add item', exact: true }).click();
    expect((await post).postDataJSON()).toMatchObject({ productUrl: HEB_URL, store: 'H-E-B' });
  });

  test('a typed-in meal row fills and keeps its Store the same way', async ({ signedInPage: page }) => {
    await page.goto('/meal/new');
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();
    const row = page.locator('.ingredient-row');
    const url = row.getByLabel('Product URL', { exact: true });
    const store = row.getByLabel('Store', { exact: true });

    await url.pressSequentially(HEB_URL);
    await expect(store).toHaveValue('');
    await url.press('Tab');
    await expect(store).toHaveValue('H-E-B');
    await expect(url).toHaveValue(HEB_URL);

    await fillAndSettle(store, 'Costco');
    await url.fill(WALMART_URL);
    await url.press('Tab');
    await expect(store).toHaveValue('Costco');
  });

  test('records without a store use their URL and show a blank Store (AC-3)', async ({
    signedInPage: page, api, account,
  }) => {
    const item = await seedPantryItem(api, account.token, { name: 'Old Item', barcode: '', productUrl: WALMART_URL });
    const meal = await seedMeal(api, account.token, {
      name: 'Old Meal',
      ingredients: [linkedRow(item), ingredient({ name: 'Old Row', productUrl: WALMART_URL })],
    });
    await dropStoreFromAnswers(page);

    await page.goto('/shopping-list');
    await page.getByRole('checkbox').first().check();
    await expect(storeGroup(page, 'Walmart').locator('.shopping-item')).toHaveCount(2);

    await page.goto(`/meal/${meal.id}`);
    await expect(storeCells(page)).toHaveText(['Walmart', 'Walmart']);

    await page.goto(`/items?edit=${item.id}`);
    await expect(page.locator('#pantry-productUrl')).toHaveValue(WALMART_URL);
    await expect(page.locator('#pantry-store')).toHaveValue('');
    await page.locator('#pantry-productUrl').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#pantry-store')).toBeFocused();
    await expect(page.locator('#pantry-store')).toHaveValue('');

    // Tabbing through a row's URL neither fills the store nor marks the meal unsaved.
    await page.goto(`/meal/${meal.id}/edit`);
    const row = page.locator('.ingredient-row').nth(1);
    await row.getByRole('button', { name: 'Expand ingredient 2' }).click();
    const store = row.getByLabel('Store', { exact: true });
    await expect(store).toHaveValue('');
    await row.getByLabel('Product URL', { exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(store).toBeFocused();
    await expect(store).toHaveValue('');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page).not.toHaveURL(/\/edit$/);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  test('a row picked from items shows the item store, and follows a change to it', async ({
    signedInPage: page, api, account,
  }) => {
    const item = await seedPantryItem(api, account.token, { name: 'Oats', store: 'Costco', productUrl: HEB_URL });
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Oat Bowl');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '1');
    await page.getByRole('button', { name: 'Add items' }).click();
    await page.getByRole('dialog', { name: 'Add items' }).getByRole('checkbox').first().check();
    await page.getByRole('button', { name: /Add 1 to meal/ }).click();
    const row = page.locator('.ingredient-row');
    await expect(itemValue(row, 'Store')).toHaveText('Costco');

    const post = page.waitForResponse((r) => r.url().includes('/api/meals') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Save Meal' }).click();
    const response = await post;
    expect(response.request().postDataJSON().ingredients[0].store).toBe('Costco');
    const { meal } = await response.json();

    const put = await api.put(`/api/ingredients/${item.id}`, {
      ...auth(account.token), data: { ...item, store: 'Aldi' },
    });
    expect(put.status()).toBe(200);
    await page.goto(`/meal/${meal.id}/edit`);
    await row.getByRole('button', { name: 'Expand ingredient 1' }).click();
    await expect(itemValue(row, 'Store')).toHaveText('Aldi');
  });

  test('the meal view shows and sorts by the store (AC-6)', async ({ signedInPage: page, api, account }) => {
    const meal = await seedMeal(api, account.token, {
      name: 'Sorted Meal',
      ingredients: [
        ingredient({ name: 'Eggs', store: 'Dillons' }),
        ingredient({ name: 'Rice', store: 'Costco', productUrl: HEB_URL }),
        ingredient({ name: 'Milk', store: 'Bakery' }),
      ],
    });
    await page.goto(`/meal/${meal.id}`);
    // By name at first: Eggs, Milk, Rice.
    await expect(storeCells(page)).toHaveText(['Dillons', 'Bakery', 'Costco']);
    await page.getByRole('button', { name: 'Store', exact: true }).click();
    await expect(storeCells(page)).toHaveText(['Bakery', 'Costco', 'Dillons']);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.ingredient-card', { hasText: 'Rice' }).locator('.ingredient-card-amount'))
      .toContainText('· Costco');
  });

  test('swapping a line to a backup moves it to the backup store', async ({ signedInPage: page, api, account }) => {
    const oats = await seedPantryItem(api, account.token, { name: 'Oats', barcode: '', productUrl: '', store: 'Aldi' });
    const backup = await seedPantryItem(api, account.token, {
      name: 'Bulk Oats', barcode: '', productUrl: HEB_URL, store: 'Costco',
    });
    await seedMeal(api, account.token, {
      name: 'Oat Bowl', ingredients: [linkedRow(oats, { backupItemIds: [backup.id] })],
    });
    await page.goto('/shopping-list');
    await page.getByRole('checkbox').first().check();
    await expect(storeGroup(page, 'Aldi').locator('.shopping-item')).toHaveCount(1);

    await page.getByLabel('Buy instead').selectOption({ label: 'Bulk Oats' });
    await expect(storeGroup(page, 'Costco').locator('.shopping-item')).toContainText('Bulk Oats');
    await expect(storeGroup(page, 'Aldi')).toHaveCount(0);
  });

  test('the API limits the store to 60 characters and stores it trimmed (AC-4)', async ({ api, account }) => {
    const post = (store) => api.post('/api/ingredients', { ...auth(account.token), data: { name: 'X', store } });
    expect((await post('s'.repeat(61))).status()).toBe(400);
    for (const [sent, stored] of [
      ['\u{20BB7}'.repeat(60), '\u{20BB7}'.repeat(60)], [123, ''], ['  Costco  ', 'Costco'],
    ]) {
      const response = await post(sent);
      expect(response.status()).toBe(201);
      expect((await response.json()).ingredient.store).toBe(stored);
    }
  });

  test('the item form and an open row fit a 390 px screen (AC-8)', async ({ signedInPage: page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const widths = () => page.evaluate(() => [
      document.documentElement.scrollWidth, document.documentElement.clientWidth,
    ]);

    await page.goto('/items');
    await fillAndSettle(page.locator('#pantry-store'), 'S'.repeat(60));
    let [scroll, client] = await widths();
    expect(scroll).toBe(client);

    await page.goto('/meal/new');
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();
    await fillAndSettle(page.getByLabel('Store', { exact: true }), 'S'.repeat(60));
    [scroll, client] = await widths();
    expect(scroll).toBe(client);
  });
});
