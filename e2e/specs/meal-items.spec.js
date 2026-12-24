import {
  test, expect, seedPantryItem, seedMeal, fillAndSettle, breakItemList, TEST_PASSWORD,
} from '../fixtures.js';

/**
 * Rows added to a meal from items stay linked to the item (itemId). The row
 * shows the item's values read-only; only how much the recipe uses and the
 * row's notes are editable, and an edit to the item reaches the meal.
 */

const auth = (token) => ({ headers: { authorization: `Bearer ${token}` } });

const OATS = {
  name: 'Oats',
  brand: 'Mill Co',
  barcode: '',
  servingSizeQuantity: 40,
  servingSizeUnit: 'g',
  servingsPerContainer: 10,
  caloriesPerServing: 150,
  proteinPerServing: 5,
  carbsPerServing: 27,
  fatPerServing: 3,
  price: 4.25,
  productUrl: 'https://www.heb.com/e2e-oats',
};

const NOTE = 'Values come from this item. Edit it on the Items page.';
const DELETED = 'This item was deleted. The meal keeps its last saved values.';

/** The value shown beside a label in a linked row's item values. */
const itemValue = (scope, label) => scope.locator('.item-values dt', { hasText: label })
  .locator('xpath=following-sibling::dd[1]');

/** A meal row linked to the item, with the item's values as its snapshot. */
function linkedRow(item, extra = {}) {
  return {
    id: 'row-1',
    itemId: item.id,
    sourceIngredientId: item.id,
    name: item.name,
    servingSizeQuantity: item.servingSizeQuantity,
    servingSizeUnit: item.servingSizeUnit,
    servingsPerContainer: item.servingsPerContainer,
    caloriesPerServing: item.caloriesPerServing,
    proteinPerServing: item.proteinPerServing,
    carbsPerServing: item.carbsPerServing,
    fatPerServing: item.fatPerServing,
    price: item.price,
    productUrl: item.productUrl,
    servingsUsed: 2,
    ...extra,
  };
}

async function getMeal(api, account, id) {
  return (await (await api.get(`/api/meal?id=${id}`, auth(account.token))).json()).meal;
}

async function addItemsFromPicker(page, count = 1) {
  await page.getByRole('button', { name: 'Add items' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add items' });
  await expect(dialog).toBeVisible();
  const boxes = dialog.getByRole('checkbox');
  for (let i = 0; i < count; i += 1) await boxes.nth(i).check();
  await dialog.getByRole('button', { name: new RegExp(`Add ${count} to meal`) }).click();
}

test.describe('meal rows linked to items', () => {
  test('Add items makes a read-only linked row that saves its itemId (AC-1, AC-3)', async ({
    signedInPage: page, api, account,
  }) => {
    const oats = await seedPantryItem(api, account.token, OATS);

    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Linked Oats');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '1');
    await addItemsFromPicker(page);
    await expect(page.getByText('Added 1 item. Set how much each recipe uses.')).toBeVisible();

    const row = page.locator('.ingredient-row');
    await expect(row.locator('.ingredient-name-text')).toHaveText('Oats');
    await expect(itemValue(row, 'Calories')).toHaveText('150');
    await expect(itemValue(row, 'Serving size')).toHaveText('40 g');
    await expect(itemValue(row, 'Servings per container')).toHaveText('10');
    await expect(itemValue(row, 'Price per container')).toHaveText('$4.25');
    // No store chosen, so the one its Product URL names.
    await expect(itemValue(row, 'Store')).toHaveText('H-E-B');
    await expect(row.getByRole('link', { name: /Oats product page/ })).toHaveAttribute('href', OATS.productUrl);

    // The note links to the page where the item is edited.
    await expect(row.getByText(NOTE)).toBeVisible();
    await expect(row.getByRole('link', { name: 'Items page' })).toHaveAttribute('href', '/pantry');

    // Only the amount and notes are inputs.
    await expect(row.getByLabel('Servings used')).toBeVisible();
    await expect(row.getByLabel('Notes', { exact: true })).toBeVisible();
    await expect(row.getByLabel('Amount used (g)')).toBeVisible();
    for (const label of ['Ingredient 1 name', 'Calories', 'Serving size', 'Price per container', 'Product URL', 'Store',
      'Barcode', 'Or paste the nutrition text', 'Weight of 1 cup (g)']) {
      await expect(row.getByLabel(label, { exact: true }), label).toHaveCount(0);
    }
    await expect(row.getByText('Scan a label photo')).toHaveCount(0);
    await expect(row.getByRole('button', { name: 'Look up' })).toHaveCount(0);
    await expect(row.getByRole('button', { name: 'Save to items' })).toHaveCount(0);

    await fillAndSettle(row.getByLabel('Servings used'), '2');
    await fillAndSettle(row.getByLabel('Notes', { exact: true }), 'rolled');
    await expect(row.locator('.ingredient-totals')).toContainText('300.0 cal');

    const save = page.waitForResponse((r) => r.url().includes('/api/meals') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Save Meal' }).click();
    const response = await save;
    expect(response.status()).toBe(201);
    expect(response.request().postDataJSON().ingredients[0].itemId).toBe(oats.id);

    const saved = await getMeal(api, account, (await response.json()).meal.id);
    expect(saved.ingredients[0]).toMatchObject({ itemId: oats.id, servingsUsed: 2, notes: 'rolled' });
  });

  test('an edit to the item changes the meal view and its dashboard card (AC-2)', async ({
    signedInPage: page, api, account,
  }) => {
    const oats = await seedPantryItem(api, account.token, OATS);
    const meal = await seedMeal(api, account.token, {
      name: 'Oat Bowl', servingsPerMeal: 1, ingredients: [linkedRow(oats)],
    });

    await page.goto('/pantry');
    await page.locator('.meal-card', { hasText: 'Oats' }).getByRole('button', { name: 'Edit' }).click();
    await fillAndSettle(page.getByLabel('Calories', { exact: true }), '200');
    const put = page.waitForResponse((r) => r.url().includes('/api/ingredient?id=') && r.request().method() === 'PUT');
    await page.getByRole('button', { name: 'Save changes' }).click();
    expect((await put).status()).toBe(200);

    await page.goto(`/meal/${meal.id}`);
    await expect(page.locator('.ingredient-card', { hasText: 'Oats' }).locator('.meal-macros'))
      .toContainText('400 cal');

    await page.goto('/dashboard');
    await expect(page.locator('.meal-card', { hasText: 'Oat Bowl' }).locator('.meal-macros'))
      .toContainText('400 cal');

    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    await expect(itemValue(page.locator('.ingredient-row'), 'Calories')).toHaveText('200');
    // Brand comes from the item when the API resolves the row.
    await expect(itemValue(page.locator('.ingredient-row'), 'Brand')).toHaveText('Mill Co');
  });

  test('typing an amount key by key on a linked row keeps what was typed (AC-4)', async ({
    signedInPage: page, api, account,
  }) => {
    // 1 cup weighs 240 g.
    await seedPantryItem(api, account.token, {
      ...OATS, name: 'Milk', servingSizeQuantity: 1, servingSizeUnit: 'cup', density: 240 / 236.5882365,
    });
    await page.goto('/meal/new');
    await addItemsFromPicker(page);

    const row = page.locator('.ingredient-row');
    await expect(itemValue(row, 'Weight of 1 cup (g)')).toHaveText('240');
    await row.getByLabel('Amount unit').selectOption('g');
    const amount = row.getByLabel('Amount used', { exact: true });
    await amount.click();
    await amount.pressSequentially('150', { delay: 50 });
    await expect(amount).toHaveValue('150');
    await expect(row.getByLabel('Servings used')).toHaveValue('0.625');
  });

  test('a deleted item shows the saved values and the same totals (AC-5)', async ({
    signedInPage: page, api, account,
  }) => {
    const oats = await seedPantryItem(api, account.token, OATS);
    const meal = await seedMeal(api, account.token, {
      name: 'Orphan Meal', servingsPerMeal: 1, ingredients: [linkedRow(oats)],
    });

    await page.goto(`/meal/${meal.id}/edit`);
    const totals = page.locator('.totals-section').first();
    await expect(totals).toContainText('300');
    const before = await totals.innerText();

    const deleted = await api.delete(`/api/ingredient?id=${oats.id}`, auth(account.token));
    expect(deleted.ok()).toBe(true);

    await page.reload();
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    const row = page.locator('.ingredient-row');
    await expect(row.getByText(DELETED)).toBeVisible();
    await expect(row.getByText(NOTE)).toHaveCount(0);
    await expect(itemValue(row, 'Calories')).toHaveText('150');
    await expect(row.getByLabel('Calories', { exact: true })).toHaveCount(0);
    await expect(row.getByRole('button', { name: 'Save to items' })).toHaveCount(0);
    expect(await totals.innerText()).toBe(before);

    // Saving keeps the link and the snapshot.
    const put = page.waitForResponse((r) => r.url().includes('/api/meal?id=') && r.request().method() === 'PUT');
    await page.getByRole('button', { name: 'Save Meal' }).click();
    expect((await put).status()).toBe(200);
    const saved = await getMeal(api, account, meal.id);
    expect(saved.ingredients[0]).toMatchObject({ itemId: oats.id, itemMissing: true, caloriesPerServing: 150 });
  });

  test('deleting an item edited after the meal was saved keeps the totals shown before (AC-5)', async ({
    signedInPage: page, api, account,
  }) => {
    const granola = await seedPantryItem(api, account.token, { ...OATS, name: 'Granola', caloriesPerServing: 100 });
    const meal = await seedMeal(api, account.token, {
      name: 'Granola Bowl', servingsPerMeal: 1, ingredients: [linkedRow(granola)],
    });

    // The item changes after the meal's last save: the meal shows 2 x 250.
    const edited = await api.put(`/api/ingredient?id=${granola.id}`, {
      ...auth(account.token), data: { ...OATS, name: 'Granola', caloriesPerServing: 250 },
    });
    expect(edited.ok()).toBe(true);

    const card = page.locator('.meal-card', { hasText: 'Granola Bowl' }).locator('.meal-macros');
    await page.goto('/dashboard');
    await expect(card).toContainText('500 cal');
    await page.goto(`/meal/${meal.id}/edit`);
    const totals = page.locator('.totals-section').first();
    await expect(totals).toContainText('500');
    const before = await totals.innerText();

    const deleted = await api.delete(`/api/ingredient?id=${granola.id}`, auth(account.token));
    expect(deleted.ok()).toBe(true);

    await page.reload();
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    const row = page.locator('.ingredient-row');
    await expect(row.getByText(DELETED)).toBeVisible();
    await expect(itemValue(row, 'Calories')).toHaveText('250');
    expect(await totals.innerText()).toBe(before);

    await page.goto('/dashboard');
    await expect(card).toContainText('500 cal');
    const saved = await getMeal(api, account, meal.id);
    expect(saved.ingredients[0]).toMatchObject({
      itemId: granola.id, itemMissing: true, caloriesPerServing: 250, servingsUsed: 2,
    });
  });

  test("'Save to items' on a typed-in row creates the item and links the row (AC-6)", async ({
    signedInPage: page, api, account,
  }) => {
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Chips and Salsa');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '1');
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();
    const row = page.locator('.ingredient-row');
    await fillAndSettle(row.getByLabel('Ingredient 1 name'), 'Salsa');
    await fillAndSettle(row.getByLabel('Calories', { exact: true }), '20');
    await fillAndSettle(row.getByLabel('Servings used'), '1');

    const post = page.waitForResponse((r) => r.url().includes('/api/ingredients') && r.request().method() === 'POST');
    await row.getByRole('button', { name: 'Save to items' }).click();
    const created = await post;
    expect(created.status()).toBe(201);
    const itemId = (await created.json()).ingredient.id;

    await expect(row.getByText(NOTE)).toBeVisible();
    await expect(row.locator('.ingredient-name-text')).toHaveText('Salsa');
    await expect(itemValue(row, 'Calories')).toHaveText('20');
    await expect(row.getByLabel('Ingredient 1 name')).toHaveCount(0);
    await expect(row.getByRole('button', { name: 'Save to items' })).toHaveCount(0);

    const save = page.waitForResponse((r) => r.url().includes('/api/meals') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Save Meal' }).click();
    const response = await save;
    expect(response.status()).toBe(201);
    const saved = await getMeal(api, account, (await response.json()).meal.id);
    expect(saved.ingredients[0]).toMatchObject({ name: 'Salsa', itemId, sourceIngredientId: itemId });
  });

  test("updating an item from a typed-in row keeps what the row leaves blank", async ({
    signedInPage: page, api, account,
  }) => {
    const item = await seedPantryItem(api, account.token, {
      name: 'Rice Cakes',
      barcode: '4006381333931',
      price: 3.25,
      servingsPerContainer: 14,
      servingSizeQuantity: 1,
      servingSizeUnit: 'piece',
    });
    await page.goto('/meal/new');
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();
    const row = page.locator('.ingredient-row');
    await fillAndSettle(row.getByLabel('Ingredient 1 name'), 'rice cakes');
    await fillAndSettle(row.getByLabel('Calories', { exact: true }), '40');
    await row.getByRole('button', { name: 'Save to items' }).click();

    const put = page.waitForResponse(
      (r) => r.url().includes('/api/ingredient?id=') && r.request().method() === 'PUT'
    );
    await page.getByRole('alertdialog', { name: 'Update item' }).getByRole('button', { name: 'Update' }).click();
    expect((await put).status()).toBe(200);

    const { ingredients } = await (await api.get('/api/ingredients', auth(account.token))).json();
    expect(ingredients).toHaveLength(1);
    expect(ingredients[0]).toMatchObject({
      id: item.id,
      name: 'Rice Cakes',
      barcode: '4006381333931',
      price: 3.25,
      servingsPerContainer: 14,
      servingSizeQuantity: 1,
      servingSizeUnit: 'piece',
      caloriesPerServing: 40,
    });

    // The now linked row shows the item's values, not the blanks it was typed with.
    await expect(row.locator('.ingredient-name-text')).toHaveText('Rice Cakes');
    await expect(itemValue(row, 'Price per container')).toHaveText('$3.25');
    await expect(itemValue(row, 'Servings per container')).toHaveText('14');
    await expect(itemValue(row, 'Serving size')).toHaveText('1 piece');
    await expect(itemValue(row, 'Calories')).toHaveText('40');
  });

  test('a meal saved before rows were linked edits as before and stays unlinked (AC-7)', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token, { name: 'Old Meal' });

    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    const row = page.locator('.ingredient-row');
    await expect(row.getByLabel('Ingredient 1 name')).toHaveValue('E2E Peanut Butter');
    await expect(row.getByLabel('Calories', { exact: true })).toHaveValue('190');
    await expect(row.getByRole('button', { name: 'Save to items' })).toBeVisible();
    await expect(row.getByText(NOTE)).toHaveCount(0);

    await fillAndSettle(row.getByLabel('Calories', { exact: true }), '195');
    const put = page.waitForResponse((r) => r.url().includes('/api/meal?id=') && r.request().method() === 'PUT');
    await page.getByRole('button', { name: 'Save Meal' }).click();
    expect((await put).status()).toBe(200);

    const saved = await getMeal(api, account, meal.id);
    expect(saved.ingredients[0].caloriesPerServing).toBe(195);
    expect(saved.ingredients[0].itemId).toBeUndefined();
  });

  test('fits a 390 px screen with a linked row expanded (AC-9)', async ({
    signedInPage: page, api, account,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedPantryItem(api, account.token, {
      ...OATS,
      name: 'Supercalifragilisticexpialidocious'.repeat(2),
      productUrl: `https://www.heb.com/${'very-long-path-segment-'.repeat(8)}`,
    });
    await page.goto('/meal/new');
    await addItemsFromPicker(page);
    await expect(page.locator('.ingredient-row').getByText(NOTE)).toBeVisible();

    const widths = await page.evaluate(() => [
      document.documentElement.scrollWidth, document.documentElement.clientWidth,
    ]);
    expect(widths[0]).toBe(widths[1]);
  });

  test('Duplicate on the dashboard copies the linked row with its itemId', async ({
    signedInPage: page, api, account,
  }) => {
    const oats = await seedPantryItem(api, account.token, OATS);
    await seedMeal(api, account.token, { name: 'Linked Original', ingredients: [linkedRow(oats)] });

    await page.goto('/dashboard');
    const post = page.waitForResponse((r) => r.url().includes('/api/meals') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Duplicate' }).click();
    const response = await post;
    expect(response.status()).toBe(201);
    await expect(page.getByText(/Created Linked Original \(copy\)/)).toBeVisible();

    const copy = await getMeal(api, account, (await response.json()).meal.id);
    expect(copy.ingredients[0]).toMatchObject({ itemId: oats.id, servingsUsed: 2 });
  });

  test('a linked row survives the draft restored after an expired session', async ({
    signedInPage: page, api, account,
  }) => {
    const oats = await seedPantryItem(api, account.token, OATS);
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Draft With Item');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '1');
    await addItemsFromPicker(page);
    await fillAndSettle(page.getByLabel('Servings used'), '3');

    await page.evaluate(() => localStorage.setItem('token', 'revoked-token'));
    await page.getByRole('button', { name: 'Save Meal' }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.getByLabel('Email').fill(account.email);
    await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page).toHaveURL(/\/meal\/new$/);

    await expect(page.getByLabel('Meal Name')).toHaveValue('Draft With Item');
    const row = page.locator('.ingredient-row');
    await expect(row.locator('.ingredient-name-text')).toHaveText('Oats');
    const toggle = row.locator('.expand-button');
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
    await expect(row.getByText(NOTE)).toBeVisible();
    await expect(row.getByLabel('Servings used')).toHaveValue('3');

    const save = page.waitForResponse((r) => r.url().includes('/api/meals') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Save Meal' }).click();
    const response = await save;
    expect(response.status()).toBe(201);
    expect(response.request().postDataJSON().ingredients[0].itemId).toBe(oats.id);
  });
});

test.describe('item picker when the items failed to load', () => {
  const EMPTY_TEXT = 'You have no items yet. Save one from the Items page first.';
  const addDialog = (page) => page.getByRole('dialog', { name: 'Add items' });
  const openPicker = (page) => page.getByRole('button', { name: 'Add items' }).click();
  const retry = (dialog) => dialog.getByRole('button', { name: 'Retry' });
  const loadError = (dialog) => dialog.locator('.error-message');
  const toasts = (page) => page.locator('.toast-error');
  const failedLoad = (page) => page.waitForResponse(
    (r) => r.url().endsWith('/api/ingredients') && r.status() === 500
  );

  test('says so instead of saying there are no items, and Retry loads them', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token, OATS);
    const list = await breakItemList(page);
    await page.goto('/meal/new');
    await openPicker(page);
    const dialog = addDialog(page);

    await expect(loadError(dialog)).toHaveText('Could not load your items.');
    await expect(retry(dialog)).toBeVisible();
    await expect(dialog.getByText(/You have no items yet/)).toHaveCount(0);
    await expect(toasts(page)).toHaveCount(1);

    // Still down: the message and the button come back, with one toast, not two.
    const failed = failedLoad(page);
    await retry(dialog).click();
    await failed;
    await expect(retry(dialog)).toBeVisible();
    await expect(toasts(page)).toHaveCount(1);
    // Focus stayed in the dialog although the button was replaced for a moment.
    await expect(dialog.getByLabel('Search')).toBeFocused();

    list.down = false;
    await retry(dialog).click();
    await expect(dialog.locator('.picker-name')).toHaveText('Oats · Mill Co');
    await expect(loadError(dialog)).toHaveCount(0);
    await expect(retry(dialog)).toHaveCount(0);
    await expect(toasts(page)).toHaveCount(0);

    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button', { name: 'Add 1 to meal' }).click();
    await expect(page.locator('.ingredient-name-text')).toHaveText('Oats');
  });

  test('closing takes the error toast down, and reopening fetches again', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token, OATS);
    const list = await breakItemList(page);
    await page.goto('/meal/new');
    const dialog = addDialog(page);

    for (let visit = 0; visit < 2; visit += 1) {
      const failed = failedLoad(page);
      await openPicker(page);
      await failed;
      await expect(retry(dialog)).toBeVisible();
      await expect(toasts(page)).toHaveCount(1);
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(toasts(page)).toHaveCount(0);
    }

    list.down = false;
    await openPicker(page);
    await expect(dialog.locator('.picker-name')).toHaveText('Oats · Mill Co');
    await expect(loadError(dialog)).toHaveCount(0);
  });

  test('a failed reload hides the earlier list and what was checked in it cannot be added', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token, OATS);
    const list = await breakItemList(page);
    list.down = false;
    await page.goto('/meal/new');
    const dialog = addDialog(page);
    await openPicker(page);
    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    list.down = true;
    await openPicker(page);
    await expect(retry(dialog)).toBeVisible();
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Add 1 to meal' })).toBeDisabled();

    // The check is still there once the list is back.
    list.down = false;
    await retry(dialog).click();
    await expect(dialog.getByRole('checkbox')).toBeChecked();
    await expect(dialog.getByRole('button', { name: 'Add 1 to meal' })).toBeEnabled();
  });

  test('Retry on an account with no items points to the Items page', async ({
    signedInPage: page,
  }) => {
    const list = await breakItemList(page);
    await page.goto('/meal/new');
    await openPicker(page);
    const dialog = addDialog(page);

    await expect(retry(dialog)).toBeVisible();
    list.down = false;
    await retry(dialog).click();

    await expect(dialog.getByText(EMPTY_TEXT)).toBeVisible();
    await expect(loadError(dialog)).toHaveCount(0);
  });

  test('the backup picker shows the same error and Retry', async ({
    signedInPage: page, api, account,
  }) => {
    const oats = await seedPantryItem(api, account.token, OATS);
    await seedPantryItem(api, account.token, { ...OATS, name: 'Rice', brand: '' });
    const meal = await seedMeal(api, account.token, {
      name: 'Oat Bowl', ingredients: [linkedRow(oats)],
    });
    const list = await breakItemList(page);
    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    await page.getByRole('button', { name: 'Add backup for Oats', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Add backup items for Oats' });

    await expect(loadError(dialog)).toHaveText('Could not load your items.');
    await expect(dialog.getByText(/You have no items yet/)).toHaveCount(0);

    list.down = false;
    await retry(dialog).click();
    await expect(dialog.locator('.picker-name')).toHaveText('Rice');
    await expect(toasts(page)).toHaveCount(0);
  });
});
