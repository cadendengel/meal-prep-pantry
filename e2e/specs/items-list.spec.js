import { test, expect, seedPantryItem, fillAndSettle, openItems } from '../fixtures.js';

/** The AC-3 items: mixed case, one with no calories. */
const FRUIT = [
  { name: 'Apple', caloriesPerServing: 50, price: 3, brand: 'Orchardco', barcode: '1111111100001' },
  { name: 'banana', caloriesPerServing: 200, price: 1, brand: 'Orchardco', barcode: '1111111100002' },
  { name: 'Cherry', caloriesPerServing: null, price: 2, brand: 'Stonefruit', barcode: '1111111100003' },
];

async function seedFruit(api, token) {
  for (const item of FRUIT) await seedPantryItem(api, token, item);
}

const order = (page) => page.locator('.meal-card h3').allTextContents();
const sortBy = (page) => page.getByLabel('Sort by');

test.describe('items list', () => {
  test('the nav shows Items, not Pantry, and opens /items', async ({ signedInPage: page }) => {
    await page.goto('/dashboard');
    const nav = page.getByRole('navigation');
    await expect(nav.getByRole('link', { name: 'Pantry' })).toHaveCount(0);

    await nav.getByRole('link', { name: 'Items', exact: true }).click();
    await expect(page).toHaveURL(/\/items$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Items' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Add an item' })).toBeVisible();
  });

  test('a new account sees the empty state', async ({ signedInPage: page }) => {
    await page.goto('/items');
    await expect(page.getByRole('heading', { name: 'Your items (0)' })).toBeVisible();
    await expect(page.getByText('Nothing saved yet. Add your first item above.')).toBeVisible();
  });

  test('/pantry redirects to /items when signed in, replacing the history entry', async ({
    signedInPage: page,
  }) => {
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'My Meals' })).toBeVisible();
    await page.goto('/pantry');
    await expect(page).toHaveURL(/\/items$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Items' })).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('/pantry ends on the landing page when signed out', async ({ page }) => {
    await page.goto('/pantry');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('button', { name: 'Login', exact: true })).toBeVisible();
  });

  test('each sort reorders the list', async ({ signedInPage: page, api, account }) => {
    await seedFruit(api, account.token);
    await page.goto('/items');
    await expect(page.getByRole('heading', { name: 'Your items (3)' })).toBeVisible();

    await expect(sortBy(page)).toHaveValue('name-asc');
    await expect.poll(() => order(page)).toEqual(['Apple', 'banana', 'Cherry']);

    await sortBy(page).selectOption({ label: 'Name Z-A' });
    await expect.poll(() => order(page)).toEqual(['Cherry', 'banana', 'Apple']);

    await sortBy(page).selectOption({ label: 'Calories per serving (high to low)' });
    await expect.poll(() => order(page)).toEqual(['banana', 'Apple', 'Cherry']);

    await sortBy(page).selectOption({ label: 'Price (low to high)' });
    await expect.poll(() => order(page)).toEqual(['banana', 'Cherry', 'Apple']);

    await sortBy(page).selectOption({ label: 'Name A-Z' });
    await expect.poll(() => order(page)).toEqual(['Apple', 'banana', 'Cherry']);
  });

  test('recently updated puts the edited item first', async ({ signedInPage: page, api, account }) => {
    await seedFruit(api, account.token);
    await openItems(page);
    await expect.poll(() => order(page)).toEqual(['Apple', 'banana', 'Cherry']);

    await page.locator('.meal-card').filter({
      has: page.getByRole('heading', { name: 'Apple', exact: true }),
    }).getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('heading', { name: 'Edit item' })).toBeVisible();
    await fillAndSettle(page.getByLabel('Calories'), '60');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Updated Apple.')).toBeVisible();

    await sortBy(page).selectOption({ label: 'Recently updated' });
    await expect.poll(async () => (await order(page))[0]).toBe('Apple');
  });

  test('search matches a barcode', async ({ signedInPage: page, api, account }) => {
    await seedFruit(api, account.token);
    await openItems(page);

    const search = page.getByLabel('Search items');
    await expect(search).toHaveAttribute('placeholder', 'Search items');
    await fillAndSettle(search, ' 1111111100002 ');
    await expect.poll(() => order(page)).toEqual(['banana']);

    await fillAndSettle(search, '99999999');
    await expect(page.getByText('No match for that search')).toBeVisible();
  });

  test('a brand search keeps the chosen Z-A order', async ({ signedInPage: page, api, account }) => {
    await seedFruit(api, account.token);
    await openItems(page);

    await sortBy(page).selectOption({ label: 'Name Z-A' });
    await fillAndSettle(page.getByLabel('Search items'), 'ORCHARDCO');
    await expect.poll(() => order(page)).toEqual(['banana', 'Apple']);
  });

  test('adding and editing keep the chosen sort', async ({ signedInPage: page, api, account }) => {
    await seedFruit(api, account.token);
    await openItems(page);
    await sortBy(page).selectOption({ label: 'Name Z-A' });
    await expect.poll(() => order(page)).toEqual(['Cherry', 'banana', 'Apple']);

    await fillAndSettle(page.getByLabel('Name', { exact: false }).first(), 'Blueberry');
    await page.getByRole('button', { name: 'Add item', exact: true }).click();
    await expect(page.getByText('Saved Blueberry.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your items (4)' })).toBeVisible();
    await expect(sortBy(page)).toHaveValue('name-desc');
    await expect.poll(() => order(page)).toEqual(['Cherry', 'Blueberry', 'banana', 'Apple']);

    // Renaming moves the card to its Z-A place.
    await page.locator('.meal-card').filter({
      has: page.getByRole('heading', { name: 'Apple', exact: true }),
    }).getByRole('button', { name: 'Edit' }).click();
    await fillAndSettle(page.getByLabel('Name', { exact: false }).first(), 'Date');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Updated Date.')).toBeVisible();
    await expect(sortBy(page)).toHaveValue('name-desc');
    await expect.poll(() => order(page)).toEqual(['Date', 'Cherry', 'Blueberry', 'banana']);
  });

  test('create, edit and delete an item', async ({ signedInPage: page }) => {
    await openItems(page);

    await fillAndSettle(page.getByLabel('Name', { exact: false }).first(), 'Kiwi');
    await fillAndSettle(page.getByLabel('Calories'), '40');
    await page.getByRole('button', { name: 'Add item', exact: true }).click();
    await expect(page.getByText('Saved Kiwi.')).toBeVisible();
    const card = page.locator('.meal-card').filter({ has: page.getByRole('heading', { name: 'Kiwi', exact: true }) });
    await expect(card).toContainText('40 cal');

    await card.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('heading', { name: 'Edit item' })).toBeVisible();
    await fillAndSettle(page.getByLabel('Calories'), '45');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Updated Kiwi.')).toBeVisible();
    await expect(card).toContainText('45 cal');

    await card.getByRole('button', { name: 'Delete' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Delete "Kiwi"?');
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('Nothing saved yet. Add your first item above.')).toBeVisible();
  });
});

test.describe('items list that failed to load', () => {
  /**
   * Make the list answer 500 while `list.down` is set. While `list.held` is a
   * promise, the answer waits for it.
   */
  async function breakList(page) {
    const list = { down: true, held: null };
    await page.route('**/api/ingredients', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await list.held;
      return list.down
        ? route.fulfill({ status: 500, json: { error: 'E2E list is down' } })
        : route.continue();
    });
    return list;
  }

  const loadError = (page) => page.locator('.error-message');
  const retry = (page) => page.getByRole('button', { name: 'Retry' });
  const emptyState = (page) => page.getByText('Nothing saved yet. Add your first item above.');

  test('says so instead of showing an empty list, and Retry loads it', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token, { name: 'Oats' });
    const list = await breakList(page);
    await openItems(page);

    await expect(loadError(page)).toHaveText('Could not load your items.');
    await expect(page.getByRole('heading', { name: 'Your items', exact: true })).toBeVisible();
    await expect(emptyState(page)).toHaveCount(0);

    // Still down: the message and the button come back.
    const again = page.waitForResponse((r) => r.url().endsWith('/api/ingredients'));
    await retry(page).click();
    await again;
    await expect(retry(page)).toBeVisible();
    await expect(loadError(page)).toBeVisible();

    list.down = false;
    await retry(page).click();
    await expect(page.getByRole('heading', { name: 'Your items (1)' })).toBeVisible();
    await expect(page.locator('.meal-card h3')).toHaveText('Oats');
    await expect(loadError(page)).toHaveCount(0);
    await expect(retry(page)).toHaveCount(0);
  });

  test('Retry on an account with no items shows the empty state', async ({ signedInPage: page }) => {
    const list = await breakList(page);
    await openItems(page);

    list.down = false;
    await retry(page).click();

    await expect(emptyState(page)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your items (0)' })).toBeVisible();
    await expect(loadError(page)).toHaveCount(0);
  });

  test('Retry opens the item from ?edit= when the form is untouched', async ({
    signedInPage: page, api, account,
  }) => {
    const item = await seedPantryItem(api, account.token, { name: 'Oats' });
    const list = await breakList(page);
    await page.goto(`/items?edit=${item.id}`);
    await expect(retry(page)).toBeVisible();

    list.down = false;
    await retry(page).click();

    await expect(page.getByRole('heading', { name: 'Edit item' })).toBeVisible();
    await expect(page.locator('#pantry-name')).toHaveValue('Oats');
  });

  test('Retry keeps what was typed, even while it was still loading', async ({
    signedInPage: page, api, account,
  }) => {
    const item = await seedPantryItem(api, account.token, { name: 'Oats' });
    const list = await breakList(page);
    await page.goto(`/items?edit=${item.id}`);
    await expect(retry(page)).toBeVisible();

    let release;
    list.held = new Promise((resolve) => { release = resolve; });
    list.down = false;
    await retry(page).click();
    await expect(page.getByText('Loading items...')).toBeVisible();
    await fillAndSettle(page.locator('#pantry-name'), 'Rice');
    release();

    await expect(page.getByRole('heading', { name: 'Your items (1)' })).toBeVisible();
    await expect(page.locator('#pantry-name')).toHaveValue('Rice');
    await expect(page.getByRole('heading', { name: 'Add an item' })).toBeVisible();
  });
});
