import {
  test, expect, fillAndSettle, productDialog, stubOats, stubProduct, uniqueGtin,
} from '../fixtures.js';

/**
 * The "Check the product" dialog a barcode lookup opens before anything is
 * filled in. Each test programs the server's product stub with OFF_PRODUCT
 * (E2E Stub Oats: 150 kcal, 5/27/3 g per 40 g serving) under its own code.
 */

/** A product with only per-100 g nutriments and no serving size. */
const PER_100G_PRODUCT = {
  status: 1,
  product: {
    code: '7777777777772',
    product_name: 'E2E Per 100 Muesli',
    brands: 'Hundredco',
    nutriments: {
      'energy-kcal_100g': 375,
      proteins_100g: 13,
      carbohydrates_100g: 68,
      fat_100g: 7,
    },
  },
};

/** A product with a name and no nutriments at all. */
const NO_NUTRITION_PRODUCT = {
  status: 1,
  product: { code: '5555555555550', product_name: 'E2E Bare Product', nutriments: {} },
};

async function lookUpInPantry(page, barcode) {
  await page.goto('/items');
  await fillAndSettle(page.getByLabel('Barcode').first(), barcode);
  await page.getByRole('button', { name: 'Look up' }).click();
  const dialog = productDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe('barcode lookup confirm dialog', () => {
  test('shows the product and fills nothing until it is confirmed', async ({ signedInPage: page, api }) => {
    const code = await stubOats(api);
    const dialog = await lookUpInPantry(page, code);

    await expect(dialog.getByLabel('Name')).toHaveValue('E2E Stub Oats');
    await expect(dialog.getByLabel('Brand')).toHaveValue('Stubbco');
    await expect(dialog.getByLabel('Serving size')).toHaveValue('40');
    await expect(dialog.getByLabel('Unit')).toHaveValue('g');
    await expect(dialog.getByLabel('Calories')).toHaveValue('150');
    await expect(dialog.getByLabel('Protein (g)')).toHaveValue('5');
    await expect(dialog.getByLabel('Carbs (g)')).toHaveValue('27');
    await expect(dialog.getByLabel('Fat (g)')).toHaveValue('3');
    // The server names the source; the stub product has no image.
    await expect(dialog.getByText('Source: Open Food Facts')).toBeVisible();
    await expect(dialog.getByText('Values are per serving.')).toBeVisible();
    await expect(dialog.getByRole('img')).toHaveCount(0);
    // 150 kcal against 155 from 4/4/9 is within 15%.
    await expect(dialog.getByText(/differ from protein/)).toHaveCount(0);

    await expect(page.locator('#pantry-name')).toHaveValue('');
    await expect(page.locator('.toast-success')).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Use these values' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#pantry-name')).toHaveValue('E2E Stub Oats');
    await expect(page.locator('#pantry-brand')).toHaveValue('Stubbco');
    await expect(page.locator('.toast-success')).toContainText('Found E2E Stub Oats');
    // The barcode field is cleared after a confirmed lookup, as before.
    await expect(page.getByLabel('Barcode').first()).toHaveValue('');
  });

  test('keeps edits and shows the calorie warning', async ({ signedInPage: page, api }) => {
    const code = await stubOats(api);
    const dialog = await lookUpInPantry(page, code);

    await dialog.getByLabel('Calories').fill('300');
    const warning = dialog.getByText(/differ from protein, carbs and fat/);
    await expect(warning).toHaveText(
      'Calories (300) differ from protein, carbs and fat (155 kcal) by 48%. Check the label.'
    );
    // Recomputed as the user types: back within 15% clears it.
    await dialog.getByLabel('Calories').fill('160');
    await expect(warning).toHaveCount(0);
    await dialog.getByLabel('Calories').fill('300');
    await expect(warning).toBeVisible();

    await dialog.getByLabel('Name').fill('Edited Oats');
    await dialog.getByRole('button', { name: 'Use these values' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#pantry-caloriesPerServing')).toHaveValue('300');
    await expect(page.locator('#pantry-name')).toHaveValue('Edited Oats');
    await expect(page.locator('.toast-success')).toContainText('Found Edited Oats');
  });

  test('Cancel changes nothing and keeps the barcode', async ({ signedInPage: page, api }) => {
    const code = await stubOats(api);
    const dialog = await lookUpInPantry(page, code);

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#pantry-name')).toHaveValue('');
    await expect(page.locator('#pantry-caloriesPerServing')).toHaveValue('');
    await expect(page.getByLabel('Barcode').first()).toHaveValue(code);
    expect(await page.locator('.toast-success').count()).toBe(0);
  });

  test('Escape cancels too, and Enter in a field does not save the item', async ({ signedInPage: page, api }) => {
    const code = await stubOats(api);
    const dialog = await lookUpInPantry(page, code);

    await dialog.getByLabel('Calories').press('Enter');
    await expect(dialog).toBeVisible();
    await expect(page.getByRole('heading', { name: /Your items \(0\)/ })).toBeVisible();
    expect(await page.locator('.toast-success').count()).toBe(0);
    expect(await page.locator('.toast-error').count()).toBe(0);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.locator('#pantry-name')).toHaveValue('');
    await expect(page.getByLabel('Barcode').first()).toHaveValue(code);
  });

  test('says when values are per 100 g', async ({ signedInPage: page, api }) => {
    const code = uniqueGtin();
    await stubProduct(api, 'off', code, { body: { ...PER_100G_PRODUCT, product: { ...PER_100G_PRODUCT.product, code } } });
    const dialog = await lookUpInPantry(page, code);

    await expect(dialog.getByText('Values are per 100 g, because the product lists no serving size.')).toBeVisible();
    await expect(dialog.getByLabel('Serving size')).toHaveValue('100');
    await expect(dialog.getByLabel('Unit')).toHaveValue('g');
    await expect(dialog.getByLabel('Calories')).toHaveValue('375');
  });

  test('a product with no nutrition sets no serving size and does not claim per 100 g', async ({ signedInPage: page, api }) => {
    const code = uniqueGtin();
    await stubProduct(api, 'off', code, { body: { ...NO_NUTRITION_PRODUCT, product: { ...NO_NUTRITION_PRODUCT.product, code } } });
    const dialog = await lookUpInPantry(page, code);

    await expect(dialog.getByText('The product lists no nutrition values.')).toBeVisible();
    await expect(dialog.getByText(/per 100/)).toHaveCount(0);
    await expect(dialog.getByLabel('Serving size')).toHaveValue('');
    await expect(dialog.getByLabel('Calories')).toHaveValue('');

    await dialog.getByRole('button', { name: 'Use these values' }).click();
    const toast = page.locator('.toast-success');
    await expect(toast).toContainText('Found E2E Bare Product in Open Food Facts. Check the numbers before saving.');
    await expect(toast).not.toContainText('per 100');
    await expect(page.locator('#pantry-servingSizeQuantity')).toHaveValue('');
  });

  test('fills a meal ingredient row after confirming', async ({ signedInPage: page, api }) => {
    const code = await stubOats(api);
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Confirm Meal');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();
    await fillAndSettle(page.getByLabel('Ingredient 1 name'), 'Typed name');

    await fillAndSettle(page.getByLabel('Barcode'), code);
    await page.getByRole('button', { name: 'Look up' }).click();
    const dialog = productDialog(page);
    await expect(dialog).toBeVisible();
    await expect(page.getByLabel('Calories', { exact: true }).first()).toHaveValue('');

    // Enter in a dialog field must not submit the meal form.
    await dialog.getByLabel('Name').press('Enter');
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/meal\/new$/);

    await dialog.getByRole('button', { name: 'Use these values' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByLabel('Ingredient 1 name')).toHaveValue('E2E Stub Oats');
    await expect(page.getByLabel('Calories')).toHaveValue('150');
    await expect(page.getByLabel('Serving size', { exact: true })).toHaveValue('40');
  });

  test('fits a 390 px wide screen', async ({ signedInPage: page, api }) => {
    const code = await stubOats(api);
    await page.setViewportSize({ width: 390, height: 844 });
    const dialog = await lookUpInPantry(page, code);

    // Compare with clientWidth, not window.innerWidth (see mobile.spec.js).
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth).toBe(overflow.clientWidth);

    // The fields stack in one column.
    const nameBox = await dialog.getByLabel('Name').boundingBox();
    const brandBox = await dialog.getByLabel('Brand').boundingBox();
    expect(brandBox.y).toBeGreaterThan(nameBox.y + nameBox.height - 1);

    const useButton = dialog.getByRole('button', { name: 'Use these values' });
    await useButton.scrollIntoViewIfNeeded();
    await expect(useButton).toBeInViewport();
    await useButton.click();
    await expect(page.locator('#pantry-name')).toHaveValue('E2E Stub Oats');
  });
});
