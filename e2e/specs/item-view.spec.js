import {
  test, expect, seedPantryItem, seedMeal, uniqueEmail, uniqueClientIp, TEST_PASSWORD,
} from '../fixtures.js';

/** AC-1's item. Fat is saved as null so it shows '–'. */
const OATS = {
  name: 'Oats',
  brand: 'Acme',
  barcode: '1234567890128',
  servingSizeQuantity: 40,
  servingSizeUnit: 'g',
  servingsPerContainer: 10,
  caloriesPerServing: 150,
  proteinPerServing: 5,
  carbsPerServing: 27,
  fatPerServing: null,
  price: 4.99,
  productUrl: 'https://www.heb.com/oats',
  store: 'Costco',
  density: 0.4,
  notes: null,
};

/** A meal row copied from an item, linked by itemId (and backups). */
function row(item, extra = {}) {
  return {
    id: `row-${item.id}`,
    name: item.name,
    servingSizeQuantity: item.servingSizeQuantity,
    servingSizeUnit: item.servingSizeUnit,
    servingsPerContainer: item.servingsPerContainer,
    caloriesPerServing: item.caloriesPerServing,
    proteinPerServing: item.proteinPerServing,
    carbsPerServing: item.carbsPerServing,
    fatPerServing: item.fatPerServing,
    price: item.price,
    servingsUsed: 1,
    itemId: item.id,
    ...extra,
  };
}

/** Oats, plus Breakfast using it as primary and Snack using it as a backup. */
async function seedOatsInMeals(api, token) {
  const oats = await seedPantryItem(api, token, OATS);
  const rice = await seedPantryItem(api, token, { name: 'Rice', barcode: '', productUrl: '' });
  // Snack is saved first, so the API (newest first) lists it before Breakfast.
  const snack = await seedMeal(api, token, {
    name: 'Snack',
    ingredients: [row(rice, { backupItemIds: [oats.id] })],
  });
  const breakfast = await seedMeal(api, token, { name: 'Breakfast', ingredients: [row(oats)] });
  return { oats, rice, breakfast, snack };
}

const field = (page, label) => page.locator('.item-details div').filter({
  has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }),
}).locator('dd');

test.describe('item view', () => {
  test('shows every field, with – for a null one', async ({ signedInPage: page, api, account }) => {
    const oats = await seedPantryItem(api, account.token, OATS);
    await page.goto(`/items/${oats.id}`);

    await expect(page.getByRole('heading', { level: 2, name: 'Oats' })).toBeVisible();
    await expect(field(page, 'Name')).toHaveText('Oats');
    await expect(field(page, 'Brand')).toHaveText('Acme');
    await expect(field(page, 'Barcode')).toHaveText('1234567890128');
    await expect(field(page, 'Serving size')).toHaveText('40 g');
    await expect(field(page, 'Servings per container')).toHaveText('10');
    await expect(field(page, 'Calories')).toHaveText('150');
    await expect(field(page, 'Protein \\(g\\)')).toHaveText('5');
    await expect(field(page, 'Carbs \\(g\\)')).toHaveText('27');
    await expect(field(page, 'Fat \\(g\\)')).toHaveText('–');
    await expect(field(page, 'Price per container')).toHaveText('$4.99');
    await expect(field(page, 'Store')).toHaveText('Costco');
    await expect(field(page, 'Weight of 1 cup')).toHaveText('1 cup ≈ 94.6 g');
    await expect(field(page, 'Notes')).toHaveText('–');
    const link = field(page, 'Product URL').getByRole('link', { name: 'https://www.heb.com/oats' });
    await expect(link).toHaveAttribute('href', 'https://www.heb.com/oats');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(page.getByRole('link', { name: 'Back to items' })).toHaveAttribute('href', '/items');
  });

  test('lists the meals that use the item, with backups labelled', async ({
    signedInPage: page, api, account,
  }) => {
    const { oats, breakfast, snack } = await seedOatsInMeals(api, account.token);
    await page.goto(`/items/${oats.id}`);

    const uses = page.locator('.item-uses');
    await expect(uses.getByRole('heading', { name: 'Used in 2 meals' })).toBeVisible();
    await expect(uses.locator('li')).toHaveText(['Breakfast', 'Snack (backup)']);
    await expect(uses.getByRole('link', { name: 'Breakfast' })).toHaveAttribute('href', `/meal/${breakfast.id}`);
    await expect(uses.getByRole('link', { name: 'Snack' })).toHaveAttribute('href', `/meal/${snack.id}`);
  });

  test('an unused item says so', async ({ signedInPage: page, api, account }) => {
    await seedMeal(api, account.token, { name: 'Unlinked copy' });
    const item = await seedPantryItem(api, account.token, { name: 'Lonely' });
    await page.goto(`/items/${item.id}`);
    await expect(page.getByText('Not used in any meal yet.')).toBeVisible();
  });

  test('deleting a used item names the meals first; the meal keeps its row', async ({
    signedInPage: page, api, account,
  }) => {
    const { oats, breakfast } = await seedOatsInMeals(api, account.token);
    await page.goto(`/items/${oats.id}`);

    await page.getByRole('button', { name: 'Delete' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Delete item' });
    await expect(dialog).toContainText('Delete "Oats"?');
    await expect(dialog).toContainText('Used in 2 meals: Breakfast, Snack');
    await expect(dialog).toContainText("Those meals will keep this item's last saved values.");

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete' })).toBeFocused();
    await page.reload();
    await expect(page.getByRole('heading', { level: 2, name: 'Oats' })).toBeVisible();

    await page.getByRole('button', { name: 'Delete' }).click();
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(page).toHaveURL(/\/items$/);
    await expect(page.getByText('Removed Oats.')).toBeVisible();
    await expect(page.locator('.meal-card h3', { hasText: 'Oats' })).toHaveCount(0);

    await page.goto(`/meal/${breakfast.id}`);
    const oatsRow = page.locator('.ingredients-table tbody tr', { hasText: 'Oats' });
    await expect(oatsRow).toHaveCount(1);
    await expect(oatsRow).toContainText('150.0');
  });

  test('deleting from the list names the meals too', async ({ signedInPage: page, api, account }) => {
    await seedOatsInMeals(api, account.token);
    await seedPantryItem(api, account.token, { name: 'Salt', barcode: '' });
    await page.goto('/items');
    const card = page.locator('.meal-card').filter({ has: page.getByRole('heading', { name: 'Oats', exact: true }) });
    await card.getByRole('button', { name: 'Delete' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Delete item' });
    await expect(dialog).toContainText('Used in 2 meals: Breakfast, Snack');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Delete' })).toBeFocused();

    // An unused item gets the plain question.
    const salt = page.locator('.meal-card').filter({ has: page.getByRole('heading', { name: 'Salt', exact: true }) });
    await salt.getByRole('button', { name: 'Delete' }).click();
    await expect(dialog.locator('#confirm-message')).toHaveText('Delete "Salt"?');
  });

  test('more than five meals are summarised', async ({ signedInPage: page, api, account }) => {
    const oats = await seedPantryItem(api, account.token, OATS);
    for (const name of ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7']) {
      await seedMeal(api, account.token, { name, ingredients: [row(oats)] });
    }
    await page.goto(`/items/${oats.id}`);
    await expect(page.getByRole('heading', { name: 'Used in 7 meals' })).toBeVisible();

    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.locator('#confirm-message'))
      .toContainText('Used in 7 meals: M1, M2, M3, M4, M5 and 2 more.');
  });

  test('meals failing to load blocks the delete', async ({ signedInPage: page, api, account }) => {
    await seedPantryItem(api, account.token, OATS);
    await page.route('**/api/meals', (route) => (route.request().method() === 'GET'
      ? route.fulfill({ status: 500, json: { error: 'boom' } })
      : route.continue()));
    await page.goto('/items');

    const card = page.locator('.meal-card').filter({ has: page.getByRole('heading', { name: 'Oats', exact: true }) });
    await card.getByRole('button', { name: 'Delete' }).click();
    await expect(page.locator('.toast-error')).toContainText('Could not check which meals use "Oats". Nothing was deleted.');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Oats', exact: true })).toBeVisible();
  });

  test('an unknown, malformed or other account\'s id shows Item not found', async ({
    signedInPage: page, api,
  }) => {
    const register = await api.post('/api/auth/register', {
      headers: { 'x-forwarded-for': uniqueClientIp() },
      data: { name: 'Other', email: uniqueEmail(), password: TEST_PASSWORD },
    });
    expect(register.status()).toBe(201);
    const theirs = await seedPantryItem(api, (await register.json()).token, { name: 'Their oats' });

    for (const id of ['000000000000000000000000', 'not-an-id', theirs.id]) {
      await page.goto(`/items/${id}`);
      await expect(page.getByRole('heading', { name: 'Item not found' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Back to items' })).toHaveAttribute('href', '/items');
      await expect(page.getByText('Their oats')).toHaveCount(0);
    }
  });

  test('signed out, the view goes to the landing page', async ({ page }) => {
    await page.goto('/items/000000000000000000000000');
    await expect(page).toHaveURL(/\/$/);
  });

  test('Edit opens the filled form; ?edit with an unknown id shows the add form', async ({
    signedInPage: page, api, account,
  }) => {
    const oats = await seedPantryItem(api, account.token, OATS);
    await page.goto(`/items/${oats.id}`);
    await page.getByRole('button', { name: 'Edit' }).click();

    await expect(page).toHaveURL(new RegExp(`/items\\?edit=${oats.id}$`));
    await expect(page.getByRole('heading', { name: 'Edit item' })).toBeVisible();
    await expect(page.locator('#pantry-name')).toHaveValue('Oats');

    // Cancel clears ?edit, so a reload shows the add form.
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page).toHaveURL(/\/items$/);

    await page.goto('/items?edit=unknown');
    await expect(page.getByRole('heading', { name: 'Your items (1)' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Add an item' })).toBeVisible();
    await expect(page.locator('#pantry-name')).toHaveValue('');
  });

  test('the list links each item to its view', async ({ signedInPage: page, api, account }) => {
    const oats = await seedPantryItem(api, account.token, OATS);
    await page.goto('/items');
    await expect(page.getByText(
      'Save an item once and use it in any meal. Editing an item updates every meal that uses it.'
    )).toBeVisible();

    const card = page.locator('.meal-card').filter({ has: page.getByRole('heading', { name: 'Oats', exact: true }) });
    await card.getByRole('button', { name: 'View' }).click();
    await expect(page).toHaveURL(new RegExp(`/items/${oats.id}$`));

    await page.goto('/items');
    await card.getByRole('link', { name: 'Oats' }).click();
    await expect(page).toHaveURL(new RegExp(`/items/${oats.id}$`));
    await expect(page.getByRole('heading', { level: 2, name: 'Oats' })).toBeVisible();
  });

  test.describe('on a 390 px screen', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('the view does not scroll sideways', async ({ signedInPage: page, api, account }) => {
      const { oats } = await seedOatsInMeals(api, account.token);
      const put = await api.put(`/api/ingredients/${oats.id}`, {
        headers: { authorization: `Bearer ${account.token}` },
        data: {
          ...OATS,
          name: 'Oats with a rather long name that has to wrap somewhere',
          // No hyphens or spaces: nothing to break at but the CSS.
          productUrl: `https://www.heb.com/${'x'.repeat(150)}`,
          notes: 'n'.repeat(150),
        },
      });
      expect(put.status()).toBe(200);
      // The longest meal name the API accepts, with nothing to break at.
      await seedMeal(api, account.token, { name: 'M'.repeat(200), ingredients: [row(oats)] });
      await page.goto(`/items/${oats.id}`);
      await expect(page.getByRole('heading', { name: 'Used in 3 meals' })).toBeVisible();

      const widths = () => page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      let w = await widths();
      expect(w.scroll).toBe(w.client);

      await page.getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByRole('alertdialog', { name: 'Delete item' })).toContainText('Used in 3 meals');
      w = await widths();
      expect(w.scroll).toBe(w.client);
    });
  });
});
