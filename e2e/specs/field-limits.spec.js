import { test, expect, seedMeal, seedPantryItem, PANTRY_ITEM } from '../fixtures.js';

/**
 * Text inputs stop at the API's limits (lib/fieldLimits.js), and a meal
 * stops taking ingredients at 200.
 *
 * maxLength only limits what the user types or fills, so each test fills
 * more than the limit and reads back how much the input kept.
 */

const LIMIT_HINT = 'A meal can have at most 200 ingredients.';
const LIMIT_TOAST = 'A meal can have at most 200 ingredients. Remove some before adding more.';

async function fillAndMeasure(locator, text) {
  await locator.fill(text);
  return locator.evaluate((el) => el.value.length);
}

function seedIngredients(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `seed-${i}`,
    name: `Seed Ingredient ${i}`,
    servingSizeQuantity: PANTRY_ITEM.servingSizeQuantity,
    servingSizeUnit: PANTRY_ITEM.servingSizeUnit,
    servingsPerContainer: PANTRY_ITEM.servingsPerContainer,
    caloriesPerServing: PANTRY_ITEM.caloriesPerServing,
    proteinPerServing: PANTRY_ITEM.proteinPerServing,
    carbsPerServing: PANTRY_ITEM.carbsPerServing,
    fatPerServing: PANTRY_ITEM.fatPerServing,
    price: PANTRY_ITEM.price,
    servingsUsed: 1,
  }));
}

test.describe('field limits', () => {
  test('meal name and notes stop at their limits', async ({ signedInPage: page }) => {
    await page.goto('/meal/new');

    expect(await fillAndMeasure(page.getByLabel('Meal Name *', { exact: true }), 'a'.repeat(250))).toBe(200);
    expect(await fillAndMeasure(page.getByLabel('Notes (optional)', { exact: true }), 'n'.repeat(6000))).toBe(5000);
  });

  test('ingredient row text fields stop at their limits', async ({ signedInPage: page }) => {
    await page.goto('/meal/new');
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();

    const row = page.locator('.ingredient-row').first();
    expect(await fillAndMeasure(row.getByLabel('Ingredient 1 name', { exact: true }), 'i'.repeat(250))).toBe(200);
    expect(
      await fillAndMeasure(row.getByLabel('Product URL', { exact: true }), `https://example.com/${'p'.repeat(2080)}`)
    ).toBe(2048);
    expect(await fillAndMeasure(row.getByLabel('Store', { exact: true }), 's'.repeat(80))).toBe(60);
    expect(await fillAndMeasure(row.getByLabel('Notes', { exact: true }), 'x'.repeat(1200))).toBe(1000);
  });

  test('pantry form text fields stop at their limits', async ({ signedInPage: page }) => {
    await page.goto('/items');
    // The form also holds the barcode lookup, whose field is labelled
    // 'Barcode' too, so that one is picked by id.
    const form = page.locator('form:has(#pantry-name)');

    expect(await fillAndMeasure(form.getByLabel('Name *', { exact: true }), 'a'.repeat(250))).toBe(200);
    expect(await fillAndMeasure(form.getByLabel('Brand', { exact: true }), 'b'.repeat(250))).toBe(200);
    expect(await fillAndMeasure(form.locator('#pantry-barcode'), '1'.repeat(80))).toBe(64);
    expect(
      await fillAndMeasure(form.getByLabel('Product URL', { exact: true }), `https://example.com/${'p'.repeat(2080)}`)
    ).toBe(2048);
    expect(await fillAndMeasure(form.getByLabel('Store', { exact: true }), 's'.repeat(80))).toBe(60);
    expect(await fillAndMeasure(form.getByLabel('Notes', { exact: true }), 'x'.repeat(1200))).toBe(1000);
  });

  test('a meal with 200 ingredients disables both add buttons and shows the hint', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token, { name: 'Full Meal', ingredients: seedIngredients(200) });

    await page.goto(`/meal/${meal.id}/edit`);
    await expect(page.getByRole('heading', { name: 'Ingredients (200)' })).toBeVisible();
    await expect(page.getByRole('button', { name: '+ Add Ingredient' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Add items' })).toBeDisabled();
    await expect(page.getByText(LIMIT_HINT, { exact: true })).toBeVisible();
  });

  test('a meal with 199 ingredients can still add one from the pantry, then stops', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token, { name: 'Limit Oats' });
    const meal = await seedMeal(api, account.token, { name: 'Almost Full', ingredients: seedIngredients(199) });

    await page.goto(`/meal/${meal.id}/edit`);
    await expect(page.getByRole('heading', { name: 'Ingredients (199)' })).toBeVisible();
    await expect(page.getByRole('button', { name: '+ Add Ingredient' })).toBeEnabled();
    await expect(page.getByText(LIMIT_HINT, { exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Add items' }).click();
    await page.getByRole('dialog').getByLabel(/Limit Oats/).check();
    await page.getByRole('button', { name: 'Add 1 to meal' }).click();

    await expect(page.getByRole('heading', { name: 'Ingredients (200)' })).toBeVisible();
    await expect(page.getByRole('button', { name: '+ Add Ingredient' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Add items' })).toBeDisabled();
    await expect(page.getByText(LIMIT_HINT, { exact: true })).toBeVisible();
  });

  test('a pantry pick that would go past 200 adds nothing', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token, { name: 'Limit Oats' });
    await seedPantryItem(api, account.token, { name: 'Limit Rice' });
    const meal = await seedMeal(api, account.token, { name: 'Almost Full', ingredients: seedIngredients(199) });

    await page.goto(`/meal/${meal.id}/edit`);
    await expect(page.getByRole('heading', { name: 'Ingredients (199)' })).toBeVisible();

    await page.getByRole('button', { name: 'Add items' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/Limit Oats/).check();
    await dialog.getByLabel(/Limit Rice/).check();
    await page.getByRole('button', { name: 'Add 2 to meal' }).click();

    await expect(page.locator('.toast-error')).toContainText(LIMIT_TOAST);
    await expect(page.getByRole('heading', { name: 'Ingredients (199)' })).toBeVisible();
    await expect(page.getByRole('button', { name: '+ Add Ingredient' })).toBeEnabled();
  });
});
