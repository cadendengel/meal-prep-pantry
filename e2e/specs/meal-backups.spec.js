import {
  test, expect, seedPantryItem, seedMeal, fillAndSettle,
} from '../fixtures.js';

/**
 * A meal row linked to an item can list ordered backup items, bought
 * instead when the item is not available. The form edits the list (add,
 * reorder, remove, at most 10) and the meal view lists it, noting a backup
 * whose macros for the same amount differ a lot from the primary's. The
 * meal's macros, cost and serving size stay the primary's.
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
};
const OATS_B = { ...OATS, name: 'Oats B', brand: 'Brand B', caloriesPerServing: 155 };
const OATS_C = { ...OATS, name: 'Oats C', brand: 'Brand C', caloriesPerServing: 300 };

const NOTE = 'macros differ a lot from Oats';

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
    servingsUsed: 2,
    ...extra,
  };
}

async function getMeal(api, account, id) {
  return (await (await api.get(`/api/meal?id=${id}`, auth(account.token))).json()).meal;
}

const row = (page) => page.locator('.ingredient-row').first();
const backupNames = (page) => row(page).locator('.backup-list .backup-name');
const caloriesTotal = (page) => page.locator('.macro-totals .macro-item', { hasText: 'Calories:' })
  .first().locator('.macro-value');

/** Open the backup picker for the row and check items in the given order. */
async function addBackups(page, rowName, names) {
  await row(page).getByRole('button', { name: `Add backup for ${rowName}`, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: `Add backup items for ${rowName}` });
  await expect(dialog).toBeVisible();
  for (const name of names) {
    await dialog.locator('.picker-item').filter({
      has: page.locator('.picker-name', { hasText: new RegExp(`^${name}( ·|$)`) }),
    }).getByRole('checkbox').check();
  }
  await dialog.getByRole('button', { name: `Add ${names.length} as backups` }).click();
  await expect(dialog).toHaveCount(0);
}

/**
 * Open the picker and check it lists exactly the expected names. The picker
 * has no .loading marker before its fetch begins, so wait for the list itself
 * to settle instead of for the marker to be absent.
 */
async function expectPickerNames(page, rowName, expected) {
  await row(page).getByRole('button', { name: `Add backup for ${rowName}`, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: `Add backup items for ${rowName}` });
  await expect(dialog).toBeVisible();
  await expect.poll(async () => (await dialog.locator('.picker-name').allInnerTexts())
    .map((t) => t.split(' · ')[0].trim()).sort()).toEqual([...expected].sort());
  return dialog;
}

async function saveEdit(page) {
  const put = page.waitForResponse((r) => r.url().includes('/api/meal?id=') && r.request().method() === 'PUT');
  await page.getByRole('button', { name: 'Save Meal' }).click();
  const response = await put;
  expect(response.status()).toBe(200);
  return response;
}

async function expectNoSideScroll(page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBe(clientWidth);
}

test.describe('backup items on linked meal rows', () => {
  test('adds, reorders, removes and saves backups; the picker hides the primary and current backups (AC-1, AC-2, AC-4)', async ({
    signedInPage: page, api, account,
  }) => {
    const oats = await seedPantryItem(api, account.token, OATS);
    const oatsB = await seedPantryItem(api, account.token, OATS_B);
    const oatsC = await seedPantryItem(api, account.token, OATS_C);
    const rice = await seedPantryItem(api, account.token, { ...OATS, name: 'Rice', brand: '' });
    const meal = await seedMeal(api, account.token, {
      name: 'Oat Bowl', servingsPerMeal: 1,
      ingredients: [linkedRow(oats), linkedRow(rice, { id: 'row-2', servingsUsed: 1 })],
    });

    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    await expect(row(page).getByRole('heading', { name: 'Backup items', level: 4 })).toBeVisible();
    await expect(row(page).getByText('No backup items yet.')).toBeVisible();
    await expect(caloriesTotal(page)).toHaveText('450.0');
    const contributes = await row(page).locator('.ingredient-totals').innerText();

    // The picker lists everything but the row's own item, including items other rows use.
    let picker = await expectPickerNames(page, 'Oats', ['Oats B', 'Oats C', 'Rice']);
    await picker.getByRole('button', { name: 'Cancel' }).click();

    await addBackups(page, 'Oats', ['Oats B']);
    picker = await expectPickerNames(page, 'Oats', ['Oats C', 'Rice']);
    await picker.getByRole('button', { name: 'Cancel' }).click();

    // Oats C has twice the calories: the meal's totals stay the primary's.
    await addBackups(page, 'Oats', ['Oats C']);
    await expect(backupNames(page)).toHaveText(['Oats B · Brand B', 'Oats C · Brand C']);
    await expect(caloriesTotal(page)).toHaveText('450.0');
    expect(await row(page).locator('.ingredient-totals').innerText()).toBe(contributes);

    await expect(row(page).getByRole('button', { name: 'Move up Oats B', exact: true })).toBeDisabled();
    await expect(row(page).getByRole('button', { name: 'Move down Oats C', exact: true })).toBeDisabled();
    await row(page).getByRole('button', { name: 'Move up Oats C', exact: true }).click();
    await expect(backupNames(page)).toHaveText(['Oats C · Brand C', 'Oats B · Brand B']);

    let response = await saveEdit(page);
    expect(response.request().postDataJSON().ingredients[0].backupItemIds).toEqual([oatsC.id, oatsB.id]);
    let saved = await getMeal(api, account, meal.id);
    expect(saved.ingredients[0].backupItemIds).toEqual([oatsC.id, oatsB.id]);
    expect(saved.ingredients[0].backups.map((b) => b.name)).toEqual(['Oats C', 'Oats B']);
    expect(saved.ingredients[1].backupItemIds).toBeUndefined();

    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    await expect(backupNames(page)).toHaveText(['Oats C · Brand C', 'Oats B · Brand B']);
    await expect(caloriesTotal(page)).toHaveText('450.0');

    await row(page).getByRole('button', { name: 'Remove Oats C', exact: true }).click();
    await expect(backupNames(page)).toHaveText(['Oats B · Brand B']);
    response = await saveEdit(page);
    saved = await getMeal(api, account, meal.id);
    expect(saved.ingredients[0].backupItemIds).toEqual([oatsB.id]);
    expect(saved.ingredients[0].servingsUsed).toBe(2);
  });

  test('keeps the order items were checked in and caps a row at 10 backups (AC-3)', async ({
    signedInPage: page, api, account,
  }) => {
    const oats = await seedPantryItem(api, account.token, OATS);
    const alts = [];
    for (let i = 1; i <= 11; i += 1) {
      const name = `Alt ${String(i).padStart(2, '0')}`;
      alts.push(await seedPantryItem(api, account.token, { ...OATS, name, brand: '' }));
    }
    const meal = await seedMeal(api, account.token, {
      name: 'Capped Bowl', servingsPerMeal: 1, ingredients: [linkedRow(oats)],
    });

    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();

    // Picked out of list order: the list keeps the order of checking.
    await addBackups(page, 'Oats', ['Alt 03', 'Alt 01', 'Alt 02']);
    await expect(backupNames(page)).toHaveText(['Alt 03', 'Alt 01', 'Alt 02']);

    // Choosing more than the cap leaves adds nothing.
    await addBackups(page, 'Oats', ['Alt 04', 'Alt 05', 'Alt 06', 'Alt 07', 'Alt 08', 'Alt 09', 'Alt 10', 'Alt 11']);
    await expect(page.getByText('A row can have at most 10 backup items. Remove some before adding more.')).toBeVisible();
    await expect(backupNames(page)).toHaveCount(3);

    const addButton = row(page).getByRole('button', { name: 'Add backup for Oats', exact: true });
    await expect(addButton).toBeEnabled();
    await expect(row(page).getByText('At most 10 backup items.')).toHaveCount(0);
    await addBackups(page, 'Oats', ['Alt 04', 'Alt 05', 'Alt 06', 'Alt 07', 'Alt 08', 'Alt 09', 'Alt 10']);
    await expect(backupNames(page)).toHaveCount(10);
    await expect(addButton).toBeDisabled();
    await expect(row(page).getByText('At most 10 backup items.')).toBeVisible();

    await saveEdit(page);
    const saved = await getMeal(api, account, meal.id);
    expect(saved.ingredients[0].backupItemIds).toEqual([2, 0, 1, 3, 4, 5, 6, 7, 8, 9].map((i) => alts[i].id));

    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    await expect(addButton).toBeDisabled();
    await row(page).getByRole('button', { name: 'Remove Alt 05', exact: true }).click();
    await expect(addButton).toBeEnabled();
    await expect(row(page).getByText('At most 10 backup items.')).toHaveCount(0);
  });

  test('the meal view lists backups in order and notes a big macro difference (AC-5)', async ({
    signedInPage: page, api, account,
  }) => {
    const oats = await seedPantryItem(api, account.token, OATS);
    const oatsB = await seedPantryItem(api, account.token, OATS_B);
    const oatsC = await seedPantryItem(api, account.token, OATS_C);
    const meal = await seedMeal(api, account.token, {
      name: 'Oat Bowl', servingsPerMeal: 1,
      ingredients: [linkedRow(oats, { backupItemIds: [oatsC.id, oatsB.id] })],
    });

    await page.goto(`/meal/${meal.id}`);
    const cell = page.locator('.ingredients-table tbody th', { hasText: 'Oats' });
    await expect(cell.locator('.ingredient-backups')).toContainText('Backups:');
    const items = cell.locator('.ingredient-backups li');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toHaveText(`Oats C · Brand C ${NOTE}`);
    await expect(items.nth(0).locator('.backup-note')).toHaveText(NOTE);
    await expect(items.nth(1)).toHaveText('Oats B · Brand B');
    await expect(items.nth(1).locator('.backup-note')).toHaveCount(0);

    // The macros shown stay the primary's: 2 x 150 cal.
    await expect(page.locator('.ingredients-table tbody tr').first().locator('td').nth(2)).toHaveText('300.0');
    await expect(page.locator('.macro-totals .macro-value').first()).toHaveText('300.0');

    // The phone layout lists them too, and fits 390 px.
    await page.setViewportSize({ width: 390, height: 844 });
    const card = page.locator('.ingredient-card', { hasText: 'Oats' });
    await expect(card.locator('.ingredient-backups')).toBeVisible();
    await expect(card.locator('.ingredient-backups')).toContainText('Backups:');
    await expect(card.locator('.ingredient-backups li')).toHaveText([`Oats C · Brand C ${NOTE}`, 'Oats B · Brand B']);
    await expect(card.locator('.meal-macros')).toContainText('300 cal');
    await expectNoSideScroll(page);
  });

  test('the meal view notes a deleted primary item (requirement 5)', async ({
    signedInPage: page, api, account,
  }) => {
    const oats = await seedPantryItem(api, account.token, OATS);
    const oatsB = await seedPantryItem(api, account.token, OATS_B);
    const meal = await seedMeal(api, account.token, {
      name: 'Orphan Bowl', servingsPerMeal: 1,
      ingredients: [linkedRow(oats, { backupItemIds: [oatsB.id] })],
    });
    const deleted = await api.delete(`/api/ingredient?id=${oats.id}`, auth(account.token));
    expect(deleted.ok()).toBe(true);

    await page.goto(`/meal/${meal.id}`);
    const cell = page.locator('.ingredients-table tbody th', { hasText: 'Oats' });
    await expect(cell.getByText('Item deleted; showing last saved values.')).toBeVisible();
    await expect(cell.locator('.ingredient-backups li')).toHaveText(['Oats B · Brand B']);
  });

  test('an old meal without links shows no backups on its view or form (AC-7)', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token, { name: 'Old Meal' });

    await page.goto(`/meal/${meal.id}`);
    await expect(page.locator('.ingredients-table')).toContainText('E2E Peanut Butter');
    await expect(page.getByText('Backups:')).toHaveCount(0);
    await expect(page.getByText('Item deleted; showing last saved values.')).toHaveCount(0);

    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    await expect(row(page).getByLabel('Ingredient 1 name')).toHaveValue('E2E Peanut Butter');
    await expect(page.getByRole('heading', { name: 'Backup items' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Add backup/ })).toHaveCount(0);
  });

  test('Enter in the backup picker search does not save the meal (AC-8)', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token, OATS);
    await seedPantryItem(api, account.token, OATS_B);

    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Unsaved Bowl');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '1');
    await page.getByRole('button', { name: 'Add items' }).click();
    const addDialog = page.getByRole('dialog', { name: 'Add items' });
    await addDialog.locator('.picker-item', { hasText: 'Mill Co' }).getByRole('checkbox').check();
    await addDialog.getByRole('button', { name: 'Add 1 to meal' }).click();

    // The new row starts expanded.
    await row(page).getByRole('button', { name: 'Add backup for Oats', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Add backup items for Oats' });
    const search = dialog.getByLabel('Search');
    await expect(search).toBeFocused();
    await search.fill('Oats B');
    await search.press('Enter');

    await page.waitForTimeout(1000);
    expect(new URL(page.url()).pathname).toBe('/meal/new');
    await expect(dialog).toBeVisible();
    const meals = await (await api.get('/api/meals', auth(account.token))).json();
    expect(meals.meals ?? meals).toHaveLength(0);
  });

  test('a form row with 3 backups fits a 390 px screen (AC-9)', async ({
    signedInPage: page, api, account,
  }) => {
    const oats = await seedPantryItem(api, account.token, OATS);
    const long = 'Extra Long Rolled Oats Name That Keeps Going';
    const backups = [];
    for (const n of [1, 2, 3]) {
      backups.push(await seedPantryItem(api, account.token, {
        ...OATS, name: `${long} ${n}`, brand: 'A Rather Long Brand Name Incorporated',
      }));
    }
    const meal = await seedMeal(api, account.token, {
      name: 'Phone Bowl', servingsPerMeal: 1,
      ingredients: [linkedRow(oats, { backupItemIds: backups.map((b) => b.id) })],
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    await expect(backupNames(page)).toHaveCount(3);
    await expect(row(page).getByRole('button', { name: `Remove ${long} 3`, exact: true })).toBeVisible();
    await expectNoSideScroll(page);
  });
});
