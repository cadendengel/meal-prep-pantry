import {
  test, expect, seedMeal, setOcrResult, uploadLabelImage, fillAndSettle, OFF_PRODUCT,
  confirmProduct,
} from '../fixtures.js';

/**
 * Entering a meal ingredient's amount in any weight or volume unit, using
 * the ingredient's density ("Weight of 1 cup (g)").
 *
 * servingsUsed stays the only stored quantity. The amount unit is display
 * state, so macros, cost and scaling keep working on servings. A row with
 * no density, which includes every meal saved before densities existed,
 * must look and behave exactly as before.
 */

const CUP_LABEL = 'Serving size 1 cup (240g)\nCalories 150\nProtein 9g';

/** Open /meal/new with one blank ingredient row, expanded. */
async function addIngredientRow(page) {
  await page.goto('/meal/new');
  await fillAndSettle(page.getByLabel('Meal Name'), 'Units Meal');
  await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');
  await page.getByRole('button', { name: '+ Add Ingredient' }).click();
  await expect(page.getByLabel('Serving size', { exact: true })).toBeVisible();
}

/** A 1 cup serving of 100 calories that weighs 118.3 g (density 0.5). */
async function fillCupIngredient(page) {
  await fillAndSettle(page.getByLabel('Ingredient 1 name'), 'Cup Oats');
  await fillAndSettle(page.getByLabel('Serving size', { exact: true }), '1');
  await page.getByLabel('Unit', { exact: true }).selectOption('cup');
  await fillAndSettle(page.getByLabel('Calories'), '100');
  await fillAndSettle(page.getByLabel('Weight of 1 cup (g)'), '118.3');
}

const servingsHint = (page) => page.locator('.field-hint', { hasText: /^=/ });

test.describe('filling the density', () => {
  test('pasted label text fills the cup weight', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await fillAndSettle(page.getByLabel('Or paste the nutrition text'), CUP_LABEL);
    await page.getByRole('button', { name: 'Parse text' }).click();

    await expect(page.getByLabel('Serving size', { exact: true })).toHaveValue('1');
    await expect(page.getByLabel('Unit', { exact: true })).toHaveValue('cup');
    await expect(page.getByLabel('Weight of 1 cup (g)')).toHaveValue('240');
  });

  test('a scanned label photo fills the cup weight', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { text: CUP_LABEL });
    await uploadLabelImage(page);

    await expect(page.locator('.toast-success')).toBeVisible();
    await expect(page.getByLabel('Weight of 1 cup (g)')).toHaveValue('240');
  });

  test('a barcode lookup fills the cup weight when the product has one', async ({ signedInPage: page }) => {
    // Registered after the fixture's route, so it takes priority.
    await page.route('**/world.openfoodfacts.org/**', (route) => route.fulfill({
      json: { ...OFF_PRODUCT, product: { ...OFF_PRODUCT.product, serving_size: '1 cup (240 g)' } },
    }));
    await addIngredientRow(page);
    await fillAndSettle(page.getByLabel('Barcode').first(), '9999999999994');
    await page.getByRole('button', { name: 'Look up' }).click();
    await confirmProduct(page);

    await expect(page.getByLabel('Weight of 1 cup (g)')).toHaveValue('240');
  });

  test('a barcode lookup without a density keeps the entered cup weight', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await fillAndSettle(page.getByLabel('Weight of 1 cup (g)'), '118.3');
    // The fixture's stub product has a "40 g" serving: no density.
    await fillAndSettle(page.getByLabel('Barcode').first(), '9999999999994');
    await page.getByRole('button', { name: 'Look up' }).click();
    await confirmProduct(page);

    await expect(page.getByLabel('Calories')).toHaveValue('150');
    await expect(page.getByLabel('Weight of 1 cup (g)')).toHaveValue('118.3');
  });
});

test.describe('filling the serving size', () => {
  test('pasted label text fills the leading amount, not the grams', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await fillAndSettle(page.getByLabel('Or paste the nutrition text'), 'Serving size 2 tbsp (32 g)\nCalories 190');
    await page.getByRole('button', { name: 'Parse text' }).click();

    await expect(page.getByLabel('Calories')).toHaveValue('190');
    await expect(page.getByLabel('Serving size', { exact: true })).toHaveValue('2');
    await expect(page.getByLabel('Unit', { exact: true })).toHaveValue('tbsp');
  });

  test('a barcode lookup fills a fractional cup', async ({ signedInPage: page }) => {
    await page.route('**/world.openfoodfacts.org/**', (route) => route.fulfill({
      json: { ...OFF_PRODUCT, product: { ...OFF_PRODUCT.product, serving_size: '1/2 cup (60 g)' } },
    }));
    await addIngredientRow(page);
    await fillAndSettle(page.getByLabel('Barcode').first(), '9999999999994');
    await page.getByRole('button', { name: 'Look up' }).click();
    await confirmProduct(page);

    await expect(page.getByLabel('Calories')).toHaveValue('150');
    await expect(page.getByLabel('Serving size', { exact: true })).toHaveValue('0.5');
    await expect(page.getByLabel('Unit', { exact: true })).toHaveValue('cup');
  });
});

test.describe('entering the amount in another unit', () => {
  test('grams for a cup serving set the servings, and save through them', async ({
    signedInPage: page, api, account,
  }) => {
    await addIngredientRow(page);
    await fillCupIngredient(page);

    const amountUnit = page.getByLabel('Amount unit');
    await expect(amountUnit).toHaveValue('cup');
    await expect(amountUnit.locator('option')).toHaveText(['g', 'oz', 'lb', 'ml', 'l', 'cup', 'tbsp', 'tsp']);
    await expect(page.getByLabel('Amount used', { exact: true })).toBeVisible();

    await amountUnit.selectOption('g');
    await fillAndSettle(page.getByLabel('Amount used', { exact: true }), '236.6');

    await expect(page.getByLabel('Servings used')).toHaveValue('2');
    await expect(page.locator('.ingredient-totals')).toContainText('200.0 cal');
    await expect(servingsHint(page)).toHaveText('= 2.0 cup ≈ 236.6 g (converted using density)');

    // Changing the display unit never changes the stored servings.
    await amountUnit.selectOption('ml');
    await expect(page.getByLabel('Amount used', { exact: true })).toHaveValue('473.18');
    await expect(page.getByLabel('Servings used')).toHaveValue('2');
    await amountUnit.selectOption('g');

    const saveRequest = page.waitForRequest(
      (r) => r.url().includes('/api/meals') && r.method() === 'POST'
    );
    await page.getByRole('button', { name: 'Save Meal' }).click();
    const sent = (await saveRequest).postDataJSON().ingredients[0];
    expect(sent.servingsUsed).toBe(2);
    expect(sent.density).toBeCloseTo(0.5, 4);
    await expect(page).toHaveURL(/\/dashboard$/);

    const listed = await api.get('/api/meals', { headers: { authorization: `Bearer ${account.token}` } });
    const meal = (await listed.json()).meals.find((m) => m.name === 'Units Meal');
    expect(meal.ingredients[0].servingsUsed).toBe(2);
    expect(meal.ingredients[0].density).toBeCloseTo(0.5, 4);

    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    await expect(page.getByLabel('Servings used')).toHaveValue('2');
    await expect(page.getByLabel('Weight of 1 cup (g)')).toHaveValue('118.3');
    // The unit choice is not saved, so it is back on the serving unit.
    await expect(page.getByLabel('Amount unit')).toHaveValue('cup');
    await expect(page.getByLabel('Amount used', { exact: true })).toHaveValue('2');
  });

  test('scaling the recipe scales the converted amount', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await fillCupIngredient(page);
    await page.getByLabel('Amount unit').selectOption('g');
    await fillAndSettle(page.getByLabel('Amount used', { exact: true }), '236.6');
    await expect(page.getByLabel('Servings used')).toHaveValue('2');

    await fillAndSettle(page.getByLabel('Scale recipe to'), '4');
    await page.getByRole('button', { name: 'Scale', exact: true }).click();
    await expect(page.getByText(/Scaled from 2 to 4 servings/)).toBeVisible();

    await expect(page.getByLabel('Amount unit')).toHaveValue('g');
    await expect(page.getByLabel('Amount used', { exact: true })).toHaveValue('473.2');
    await expect(page.getByLabel('Servings used')).toHaveValue('4');
  });

  // Typed key by key, each keystroke stores servings to 4 decimals. The
  // field must keep what was typed, not redraw those servings at 2 decimals
  // (150 g on a 240 g cup once became 1.01 g mid-entry).
  test('typing the amount key by key keeps exactly what was typed', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await fillAndSettle(page.getByLabel('Or paste the nutrition text'), CUP_LABEL);
    await page.getByRole('button', { name: 'Parse text' }).click();
    await expect(page.getByLabel('Weight of 1 cup (g)')).toHaveValue('240');

    const amount = page.getByLabel('Amount used', { exact: true });
    const amountUnit = page.getByLabel('Amount unit');
    await amountUnit.selectOption('g');
    await amount.click();
    await amount.pressSequentially('150', { delay: 50 });
    await expect(amount).toHaveValue('150');
    await expect(page.getByLabel('Servings used')).toHaveValue('0.625');
    await expect(page.locator('.ingredient-totals')).toContainText('93.8 cal');

    await amountUnit.selectOption('ml');
    await amount.fill('');
    await amount.pressSequentially('200', { delay: 50 });
    await expect(amount).toHaveValue('200');
    await expect(page.getByLabel('Servings used')).toHaveValue('0.8454');

    await amount.fill('');
    await amount.pressSequentially('236.6', { delay: 50 });
    await expect(amount).toHaveValue('236.6');
    await expect(page.getByLabel('Servings used')).toHaveValue('1');

    // Changing the unit after typing redraws the stored servings in it.
    await amountUnit.selectOption('g');
    await expect(amount).toHaveValue('240');
  });

  test('a mass serving shows the volume in ml in the hint', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await fillAndSettle(page.getByLabel('Serving size', { exact: true }), '32');
    await fillAndSettle(page.getByLabel('Weight of 1 cup (g)'), '118.3');
    await fillAndSettle(page.getByLabel('Servings used'), '1');

    await expect(page.getByLabel('Amount unit')).toHaveValue('g');
    await expect(servingsHint(page)).toHaveText('= 32.0 g ≈ 64.0 ml (converted using density)');
  });
});

test.describe('without a density', () => {
  test('the row works exactly as before', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await fillAndSettle(page.getByLabel('Serving size', { exact: true }), '32');
    await expect(page.getByLabel('Weight of 1 cup (g)')).toHaveValue('');

    await expect(page.getByLabel('Amount unit')).toHaveCount(0);
    await fillAndSettle(page.getByLabel('Amount used (g)'), '50');
    await expect(page.getByLabel('Servings used')).toHaveValue('1.5625');
    await expect(servingsHint(page)).toHaveText('= 50.0 g');
  });

  test('emptying the cup weight brings back the plain row', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await fillCupIngredient(page);
    await expect(page.getByLabel('Amount unit')).toBeVisible();

    await fillAndSettle(page.getByLabel('Weight of 1 cup (g)'), '');
    await expect(page.getByLabel('Amount unit')).toHaveCount(0);
    await expect(page.getByLabel('Amount used (cup)')).toBeVisible();
  });

  test('a meal saved without any density opens with the same servings and totals', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token, { name: 'Old Meal' });
    // The API now stores a missing density as null (FAC-128).
    expect(meal.ingredients[0].density).toBeNull();

    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();

    await expect(page.getByLabel('Servings used')).toHaveValue('1.5625');
    await expect(page.getByLabel('Amount used (g)')).toHaveValue('50');
    await expect(page.getByLabel('Weight of 1 cup (g)')).toHaveValue('');
    await expect(page.getByLabel('Amount unit')).toHaveCount(0);
    await expect(servingsHint(page)).toHaveText('= 50.0 g');
    // 190 cal x 1.5625 servings.
    await expect(page.locator('.ingredient-totals')).toContainText('296.9 cal');
  });
});

test('count servings never get a unit choice', async ({ signedInPage: page }) => {
  await addIngredientRow(page);
  await fillAndSettle(page.getByLabel('Serving size', { exact: true }), '1');
  await page.getByLabel('Unit', { exact: true }).selectOption('slice');
  await fillAndSettle(page.getByLabel('Weight of 1 cup (g)'), '118.3');

  await expect(page.getByLabel('Amount unit')).toHaveCount(0);
  await expect(page.getByLabel(/^Amount used/)).toHaveCount(0);
});

test('the amount row fits a phone', async ({ signedInPage: page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await addIngredientRow(page);
  await fillCupIngredient(page);

  await expect(page.getByLabel('Amount unit')).toBeVisible();
  await expect(page.getByLabel('Amount used', { exact: true })).toBeVisible();

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBe(overflow.innerWidth);
});
