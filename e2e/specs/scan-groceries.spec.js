import { fileURLToPath } from 'node:url';
import {
  test, expect, fillAndSettle, productDialog, seedPantryItem, setOcrResult, stubOats, stubProduct,
  uniqueGtin, OCR_FULL_LABEL, TINY_PNG,
} from '../fixtures.js';
import { hasValidCheckDigit, sameBarcode } from '../../lib/gtin.js';

const BARCODE_PHOTO = fileURLToPath(new URL('../fixtures/barcode-ean13.png', import.meta.url));

/**
 * /pantry/scan: look up, check and save one item after another, and ask
 * before duplicating a barcode that is already on a saved item.
 *
 * Lookups go through the server, which caches every answer for the whole
 * run, so each test programs the server's product stub under its own fresh
 * codes (uniqueGtin). A soup code is a 12-digit UPC-A whose 13-digit form
 * starts with 0, to exercise the UPC-A to EAN-13 match.
 */

/**
 * Program a muesli product under a fresh code.
 *
 * @param {import('@playwright/test').APIRequestContext} api - Request context
 * @returns {Promise<string>} The 13-digit code to type
 */
async function stubMuesli(api) {
  const code = uniqueGtin();
  await stubProduct(api, 'off', code, {
    body: {
      status: 1,
      product: {
        code,
        product_name: 'E2E Scan Muesli',
        brands: 'Mueslico',
        serving_size: '50 g',
        nutriments: {
          'energy-kcal_serving': 190, proteins_serving: 6, carbohydrates_serving: 33, fat_serving: 4,
        },
      },
    },
  });
  return code;
}

/**
 * Program a soup product under a fresh UPC-A, which Open Food Facts knows by
 * its 13-digit form.
 *
 * @param {import('@playwright/test').APIRequestContext} api - Request context
 * @returns {Promise<{upc: string, ean: string}>} The 12-digit code to type and its 13-digit form
 */
async function stubSoup(api) {
  // Digits 1 to 11 of a fresh 13-digit code stay unique per test and worker.
  const body = uniqueGtin().slice(1, 12);
  let upc = null;
  for (let digit = 0; digit <= 9 && upc === null; digit += 1) {
    if (hasValidCheckDigit(body + digit)) upc = body + digit;
  }
  const ean = `0${upc}`;
  await stubProduct(api, 'off', ean, {
    body: {
      status: 1,
      product: {
        code: ean,
        product_name: 'E2E Scan Soup',
        brands: 'Soupco',
        serving_size: '120 g',
        nutriments: {
          'energy-kcal_serving': 90, proteins_serving: 2, carbohydrates_serving: 17, fat_serving: 1,
        },
      },
    },
  });
  return { upc, ean };
}

async function lookUp(page, code) {
  const field = page.getByLabel('Barcode');
  await fillAndSettle(field, code);
  await page.getByRole('button', { name: 'Look up' }).click();
}

/** Scan a label in the product dialog, with the OCR stub answering `text`, and wait for Calories. */
async function scanLabel(page, text, calories) {
  const dialog = productDialog(page);
  await expect(dialog).toBeVisible();
  await setOcrResult(page, { text });
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'label.png', mimeType: 'image/png', buffer: TINY_PNG,
  });
  await expect(dialog.getByLabel('Calories')).toHaveValue(calories);
}

async function listIngredients(api, token) {
  const response = await api.get('/api/ingredients', { headers: { authorization: `Bearer ${token}` } });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).ingredients;
}

async function seedSoup(api, token, ean) {
  return seedPantryItem(api, token, {
    name: 'E2E Scan Soup',
    brand: 'Soupco',
    barcode: ean,
    packageSize: '10.75 oz',
    caloriesPerServing: 80,
    price: 4.99,
    notes: 'keep me',
    productUrl: 'https://www.heb.com/e2e-soup',
  });
}

test.describe('Scan groceries', () => {
  test('is reached from Items and shows the empty state', async ({ signedInPage: page }) => {
    await page.goto('/items');
    await page.getByRole('button', { name: 'Scan groceries' }).click();
    await expect(page).toHaveURL(/\/pantry\/scan$/);
    await expect(page.getByRole('heading', { name: 'Scan groceries' })).toBeVisible();
    await expect(page.getByText('Added this session (0)')).toBeVisible();
    await expect(page.getByText('Scan or type a barcode to add your first item.')).toBeVisible();
  });

  test('saves two different codes in a row', async ({ signedInPage: page, api, account }) => {
    const oats = await stubOats(api);
    const muesli = await stubMuesli(api);
    await page.goto('/pantry/scan');

    await lookUp(page, oats);
    let dialog = productDialog(page);
    await expect(dialog.getByLabel('Name')).toHaveValue('E2E Stub Oats');
    await dialog.getByRole('button', { name: 'Save to items' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.toast-success')).toContainText('Saved E2E Stub Oats.');
    await expect(page.getByText('Added this session (1)')).toBeVisible();
    await expect(page.getByLabel('Barcode')).toHaveValue('');
    await expect(page.getByLabel('Barcode')).toBeFocused();

    await lookUp(page, muesli);
    dialog = productDialog(page);
    await expect(dialog.getByLabel('Name')).toHaveValue('E2E Scan Muesli');
    await dialog.getByRole('button', { name: 'Save to items' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Added this session (2)')).toBeVisible();

    const rows = page.locator('.scan-session-item');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('E2E Scan Muesli');
    await expect(rows.nth(1)).toContainText('E2E Stub Oats');
    await expect(rows.first().getByRole('link', { name: 'Edit in items' })).toHaveAttribute('href', '/items');

    const saved = await listIngredients(api, account.token);
    expect(saved.map((i) => i.name).sort()).toEqual(['E2E Scan Muesli', 'E2E Stub Oats']);
    expect(saved.find((i) => i.name === 'E2E Stub Oats').barcode).toBe(`0${oats}`);

    await page.goto('/items');
    await expect(page.locator('.meal-card')).toHaveCount(2);
  });

  test('asks Already in your items for a code saved in its 13-digit form', async ({ signedInPage: page, api, account }) => {
    const soup = await stubSoup(api);
    await seedSoup(api, account.token, soup.ean);
    await page.goto('/pantry/scan');

    await lookUp(page, soup.upc);
    const prompt = page.getByRole('alertdialog', { name: 'Already in your items' });
    await expect(prompt).toBeVisible();
    await expect(prompt).toContainText('"E2E Scan Soup" (10.75 oz) is already saved with this barcode.');
    await expect(prompt.getByRole('button', { name: 'Update E2E Scan Soup' })).toBeVisible();
    await expect(prompt.getByRole('button', { name: 'Add as a new size' })).toBeVisible();
    await expect(prompt.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await expect(productDialog(page)).toHaveCount(0);

    await prompt.getByRole('button', { name: 'Cancel' }).click();
    await expect(prompt).toBeHidden();
    await expect(productDialog(page)).toHaveCount(0);
    await expect(page.getByText('Added this session (0)')).toBeVisible();
    expect(await listIngredients(api, account.token)).toHaveLength(1);
  });

  test('Update keeps the seeded price and changes calories', async ({ signedInPage: page, api, account }) => {
    const soup = await stubSoup(api);
    const seeded = await seedSoup(api, account.token, soup.ean);
    await page.goto('/pantry/scan');

    await lookUp(page, soup.upc);
    await page.getByRole('button', { name: 'Update E2E Scan Soup' }).click();
    const dialog = productDialog(page);
    await expect(dialog.getByLabel('Calories')).toHaveValue('90');
    // The lookup has no package size, so the saved one is shown and kept.
    await expect(dialog.getByLabel('Package size')).toHaveValue('10.75 oz');
    await dialog.getByLabel('Calories').fill('95');
    await dialog.getByRole('button', { name: 'Save to items' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.toast-success')).toContainText('Saved E2E Scan Soup.');
    await expect(page.getByText('Added this session (1)')).toBeVisible();

    const items = (await listIngredients(api, account.token)).filter((i) => sameBarcode(i.barcode, soup.upc));
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe(seeded.id);
    expect(items[0].price).toBe(4.99);
    expect(items[0].caloriesPerServing).toBe(95);
    expect(items[0].notes).toBe('keep me');
    expect(items[0].productUrl).toBe('https://www.heb.com/e2e-soup');
    expect(items[0].packageSize).toBe('10.75 oz');
  });

  test('a new item keeps the servings per container read from a label', async ({ signedInPage: page, api, account }) => {
    const oats = await stubOats(api);
    await page.goto('/pantry/scan');

    await lookUp(page, oats);
    await scanLabel(page, OCR_FULL_LABEL, '170');
    const dialog = productDialog(page);
    await expect(dialog.getByLabel('Servings per container')).toHaveValue('8');
    await dialog.getByRole('button', { name: 'Save to items' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Added this session (1)')).toBeVisible();

    const items = await listIngredients(api, account.token);
    expect(items).toHaveLength(1);
    expect(items[0].servingsPerContainer).toBe(8);
  });

  test('a new item saves the corrected servings per container', async ({ signedInPage: page, api, account }) => {
    const oats = await stubOats(api);
    await page.goto('/pantry/scan');

    await lookUp(page, oats);
    await scanLabel(page, OCR_FULL_LABEL, '170');
    const dialog = productDialog(page);
    const perContainer = dialog.getByLabel('Servings per container');
    await expect(perContainer).toHaveValue('8');
    await perContainer.fill('6');
    await dialog.getByRole('button', { name: 'Save to items' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Added this session (1)')).toBeVisible();

    const items = await listIngredients(api, account.token);
    expect(items).toHaveLength(1);
    expect(items[0].servingsPerContainer).toBe(6);
  });

  for (const { title, typed, servings } of [
    { title: 'Update shows the saved servings per container and keeps it', typed: null, servings: 15 },
    { title: 'Update with a cleared servings per container saves none', typed: '', servings: null },
  ]) {
    test(title, async ({ signedInPage: page, api, account }) => {
      const soup = await stubSoup(api);
      await seedSoup(api, account.token, soup.ean);
      await page.goto('/pantry/scan');

      await lookUp(page, soup.upc);
      await page.getByRole('button', { name: 'Update E2E Scan Soup' }).click();
      const dialog = productDialog(page);
      const perContainer = dialog.getByLabel('Servings per container');
      await expect(perContainer).toHaveValue('15');
      if (typed !== null) await perContainer.fill(typed);
      await dialog.getByRole('button', { name: 'Save to items' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText('Added this session (1)')).toBeVisible();

      const items = await listIngredients(api, account.token);
      expect(items).toHaveLength(1);
      expect(items[0].servingsPerContainer).toBe(servings);
      expect(items[0].price).toBe(4.99);
      expect(items[0].notes).toBe('keep me');
      expect(items[0].productUrl).toBe('https://www.heb.com/e2e-soup');
    });
  }

  test('leaves servings per container blank for a product without it', async ({ signedInPage: page, api, account }) => {
    const oats = await stubOats(api);
    await page.goto('/pantry/scan');

    await lookUp(page, oats);
    const dialog = productDialog(page);
    await expect(dialog.getByLabel('Servings per container')).toHaveValue('');
    await dialog.getByRole('button', { name: 'Save to items' }).click();
    await expect(page.getByText('Added this session (1)')).toBeVisible();
    expect(await page.locator('.toast-error').count()).toBe(0);

    const items = await listIngredients(api, account.token);
    expect(items[0].servingsPerContainer).toBeNull();
  });

  test('leaves servings per container blank for Add by hand', async ({ signedInPage: page, api, account }) => {
    const unknown = uniqueGtin();
    await page.goto('/pantry/scan');

    await lookUp(page, unknown);
    await page.getByRole('button', { name: 'Add by hand' }).click();
    const dialog = productDialog(page);
    await expect(dialog.getByLabel('Servings per container')).toHaveValue('');
    await dialog.getByLabel('Name').fill('E2E Hand Rice Cakes');
    await dialog.getByRole('button', { name: 'Save to items' }).click();
    await expect(page.getByText('Added this session (1)')).toBeVisible();
    // The only error is the lookup's own, from before the dialog.
    await expect(page.locator('.toast-error')).toHaveCount(1);
    await expect(page.locator('.toast-error')).toContainText(`No product found for ${unknown}`);

    const items = await listIngredients(api, account.token);
    expect(items[0].servingsPerContainer).toBeNull();
  });

  test('Update of an older item without servings per container leaves it blank', async ({ signedInPage: page, api, account }) => {
    const soup = await stubSoup(api);
    const seeded = await seedPantryItem(api, account.token, {
      name: 'E2E Scan Soup', barcode: soup.ean, servingsPerContainer: null,
    });
    expect(seeded.servingsPerContainer).toBeNull();
    await page.goto('/pantry/scan');

    await lookUp(page, soup.upc);
    await page.getByRole('button', { name: 'Update E2E Scan Soup' }).click();
    const dialog = productDialog(page);
    await expect(dialog.getByLabel('Servings per container')).toHaveValue('');
    await dialog.getByRole('button', { name: 'Save to items' }).click();
    await expect(page.getByText('Added this session (1)')).toBeVisible();
    expect(await page.locator('.toast-error').count()).toBe(0);

    const items = await listIngredients(api, account.token);
    expect(items).toHaveLength(1);
    expect(items[0].servingsPerContainer).toBeNull();
  });

  for (const { title, text, calories, servings } of [
    { title: 'Update takes the label\'s servings per container', text: OCR_FULL_LABEL, calories: '170', servings: 8 },
    { title: 'Update keeps the saved servings per container when the label has none', text: 'Calories 200\nProtein 10g', calories: '200', servings: 15 },
  ]) {
    test(title, async ({ signedInPage: page, api, account }) => {
      const soup = await stubSoup(api);
      const seeded = await seedSoup(api, account.token, soup.ean);
      expect(seeded.servingsPerContainer).toBe(15);
      await page.goto('/pantry/scan');

      await lookUp(page, soup.upc);
      await page.getByRole('button', { name: 'Update E2E Scan Soup' }).click();
      await scanLabel(page, text, calories);
      const dialog = productDialog(page);
      await dialog.getByRole('button', { name: 'Save to items' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText('Added this session (1)')).toBeVisible();

      const items = await listIngredients(api, account.token);
      expect(items).toHaveLength(1);
      expect(items[0].caloriesPerServing).toBe(Number(calories));
      expect(items[0].servingsPerContainer).toBe(servings);
    });
  }

  test('Add as a new size leaves two items with that barcode', async ({ signedInPage: page, api, account }) => {
    const soup = await stubSoup(api);
    await seedSoup(api, account.token, soup.ean);
    await page.goto('/pantry/scan');

    await lookUp(page, soup.upc);
    await page.getByRole('button', { name: 'Add as a new size' }).click();
    const dialog = productDialog(page);
    await dialog.getByLabel('Package size').fill('22.6 oz');
    await dialog.getByRole('button', { name: 'Save to items' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Added this session (1)')).toBeVisible();

    const items = (await listIngredients(api, account.token)).filter((i) => sameBarcode(i.barcode, soup.upc));
    expect(items).toHaveLength(2);
    expect(items.map((i) => i.packageSize).sort()).toEqual(['10.75 oz', '22.6 oz']);
  });

  test('offers Add by hand for an unknown code', async ({ signedInPage: page, api, account }) => {
    // Valid check digit, never programmed in the stub, which answers not found.
    const unknown = uniqueGtin();
    await page.goto('/pantry/scan');

    await lookUp(page, unknown);
    await expect(page.locator('.toast-error')).toContainText(`No product found for ${unknown}`);
    await page.getByRole('button', { name: 'Add by hand' }).click();
    const dialog = productDialog(page);
    await expect(dialog.getByLabel('Name')).toHaveValue('');
    await dialog.getByLabel('Name').fill('E2E Hand Pencil Snack');
    await dialog.getByRole('button', { name: 'Save to items' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Added this session (1)')).toBeVisible();

    const items = await listIngredients(api, account.token);
    expect(items).toHaveLength(1);
    expect(items[0].barcode).toBe(`0${unknown}`);
  });

  test('hides Add by hand while the field holds another code than the one not found', async ({ signedInPage: page, api, account }) => {
    const unknown = uniqueGtin();
    const other = uniqueGtin();
    await page.goto('/pantry/scan');
    const field = page.getByLabel('Barcode');
    const byHand = page.getByRole('button', { name: 'Add by hand' });

    await lookUp(page, unknown);
    await expect(byHand).toBeVisible();

    await field.fill(other);
    await expect(byHand).toHaveCount(0);
    await field.fill('');
    await expect(byHand).toHaveCount(0);

    // Back to the code that was not found: it is offered again, for that code.
    await field.fill(unknown);
    await byHand.click();
    const dialog = productDialog(page);
    await dialog.getByLabel('Name').fill('E2E Hand Corrected');
    await dialog.getByRole('button', { name: 'Save to items' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Added this session (1)')).toBeVisible();
    const items = await listIngredients(api, account.token);
    expect(items.map((i) => i.barcode)).toEqual([`0${unknown}`]);
  });

  test('hides Add by hand when a barcode photo changes the field and its lookup fails', async ({ signedInPage: page }) => {
    const unknown = uniqueGtin();
    await page.addInitScript(() => { delete window.BarcodeDetector; });
    await page.goto('/pantry/scan');
    const byHand = page.getByRole('button', { name: 'Add by hand' });

    await lookUp(page, unknown);
    await expect(byHand).toBeVisible();

    await page.route('**/api/product?*', (route) => route.fulfill({
      status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'E2E lookup down' }),
    }));
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Scan a barcode photo' }).click();
    await (await chooser).setFiles(BARCODE_PHOTO);

    await expect(page.getByLabel('Barcode')).toHaveValue('9999999999994');
    await expect(page.locator('.toast-error').filter({ hasText: 'E2E lookup down' })).toBeVisible();
    await expect(byHand).toHaveCount(0);
  });

  test('empties the field after a hand-added save, so the next code is read alone', async ({ signedInPage: page, api, account }) => {
    const unknown = uniqueGtin();
    const oats = await stubOats(api);
    await page.goto('/pantry/scan');
    const field = page.getByLabel('Barcode');

    await lookUp(page, unknown);
    await expect(page.locator('.toast-error')).toContainText(`No product found for ${unknown}`);
    // Not found: the code stays, so a mistyped digit can be corrected.
    await expect(field).toHaveValue(unknown);
    await page.getByRole('button', { name: 'Add by hand' }).click();
    const dialog = productDialog(page);
    await expect(field).toHaveValue(unknown);
    await dialog.getByLabel('Name').fill('E2E Hand Crackers');
    await dialog.getByRole('button', { name: 'Save to items' }).click();
    await expect(dialog).toBeHidden();
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();

    // Typed as a scanner would, into whatever has focus: fill() would replace
    // a left-over code and hide it.
    await page.keyboard.type(oats);
    await page.keyboard.press('Enter');
    await expect(productDialog(page).getByLabel('Name')).toHaveValue('E2E Stub Oats');

    const items = await listIngredients(api, account.token);
    expect(items.map((i) => i.barcode)).toEqual([`0${unknown}`]);
  });

  test('empties the field when Add by hand is cancelled', async ({ signedInPage: page }) => {
    const unknown = uniqueGtin();
    await page.goto('/pantry/scan');
    const field = page.getByLabel('Barcode');

    await lookUp(page, unknown);
    await expect(field).toHaveValue(unknown);
    await page.getByRole('button', { name: 'Add by hand' }).click();
    await productDialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(productDialog(page)).toHaveCount(0);
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
  });

  test('empties the field when Add by hand is cancelled at Already in your items', async ({ signedInPage: page, api, account }) => {
    const unknown = uniqueGtin();
    await seedPantryItem(api, account.token, { name: 'E2E Hand Saved', barcode: `0${unknown}` });
    await page.goto('/pantry/scan');
    const field = page.getByLabel('Barcode');

    await lookUp(page, unknown);
    await expect(field).toHaveValue(unknown);
    await page.getByRole('button', { name: 'Add by hand' }).click();
    const prompt = page.getByRole('alertdialog', { name: 'Already in your items' });
    await prompt.getByRole('button', { name: 'Cancel' }).click();
    await expect(prompt).toBeHidden();
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
  });

  test('answers not found for more unknown codes in a row than UPCitemdb allows a minute', async ({ api, account }) => {
    // The real limit is 6 a minute; e2e/run.js raises it for the shared database.
    for (let i = 0; i < 8; i += 1) {
      const response = await api.get(`/api/product?gtin=${uniqueGtin()}`, {
        headers: { authorization: `Bearer ${account.token}` },
      });
      expect(response.status()).toBe(200);
      expect((await response.json()).reason).toBe('not_found');
    }
  });

  test('old items with a 12-digit, junk or missing barcode do not break the page',async ({ signedInPage: page, api, account }) => {
    const soup = await stubSoup(api);
    const muesli = await stubMuesli(api);
    await seedPantryItem(api, account.token, { name: 'Old twelve', barcode: soup.upc });
    await seedPantryItem(api, account.token, { name: 'Old junk', barcode: '123' });
    await seedPantryItem(api, account.token, { name: 'Old none', barcode: '' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/pantry/scan');

    await lookUp(page, muesli);
    await expect(productDialog(page)).toBeVisible();
    await productDialog(page).getByRole('button', { name: 'Cancel' }).click();

    await lookUp(page, soup.upc);
    await expect(page.getByRole('alertdialog', { name: 'Already in your items' })).toContainText('Old twelve');
    expect(errors).toEqual([]);
  });

  test('fits a 390 px screen', async ({ signedInPage: page, api }) => {
    const oats = await stubOats(api);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/pantry/scan');
    await lookUp(page, oats);
    const dialog = productDialog(page);
    await dialog.getByLabel('Name').fill('Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz');
    await dialog.getByRole('button', { name: 'Save to items' }).click();
    await expect(page.getByText('Added this session (1)')).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth, `/pantry/scan overflows: ${overflow.scrollWidth} > ${overflow.clientWidth}`)
      .toBeLessThanOrEqual(overflow.clientWidth);
  });
});

test('sends a signed-out visitor to the landing page', async ({ page }) => {
  await page.goto('/pantry/scan');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Scan groceries' })).toHaveCount(0);
});
