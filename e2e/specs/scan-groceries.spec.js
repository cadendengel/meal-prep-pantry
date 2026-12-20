import {
  test, expect, fillAndSettle, productDialog, seedPantryItem, OFF_PRODUCT,
} from '../fixtures.js';
import { sameBarcode } from '../../lib/gtin.js';

/**
 * /pantry/scan: look up, check and save one item after another, and ask
 * before duplicating a barcode that is already on a saved item.
 *
 * Codes (check digits valid): 9999999999994 is the fixture's default stub,
 * 7777777777772 a second product, 036000291452 a UPC-A whose 13-digit form
 * is 0036000291452.
 */

const OATS = '9999999999994';
const MUESLI = '7777777777772';
const SOUP_UPC = '036000291452';
const SOUP_EAN = '0036000291452';

const MUESLI_PRODUCT = {
  status: 1,
  product: {
    code: MUESLI,
    product_name: 'E2E Scan Muesli',
    brands: 'Mueslico',
    serving_size: '50 g',
    nutriments: {
      'energy-kcal_serving': 190, proteins_serving: 6, carbohydrates_serving: 33, fat_serving: 4,
    },
  },
};

const SOUP_PRODUCT = {
  status: 1,
  product: {
    code: SOUP_EAN,
    product_name: 'E2E Scan Soup',
    brands: 'Soupco',
    serving_size: '120 g',
    nutriments: {
      'energy-kcal_serving': 90, proteins_serving: 2, carbohydrates_serving: 17, fat_serving: 1,
    },
  },
};

/** Answer each Open Food Facts request by the code in its URL. */
async function stubProducts(page) {
  await page.route('**/world.openfoodfacts.org/**', (route) => {
    const url = route.request().url();
    if (url.includes(MUESLI)) return route.fulfill({ json: MUESLI_PRODUCT });
    if (url.includes(SOUP_EAN)) return route.fulfill({ json: SOUP_PRODUCT });
    if (url.includes(OATS.slice(1)) || url.includes(OATS)) return route.fulfill({ json: OFF_PRODUCT });
    return route.fulfill({ json: { status: 0 } });
  });
}

async function lookUp(page, code) {
  const field = page.getByLabel('Barcode');
  await fillAndSettle(field, code);
  await page.getByRole('button', { name: 'Look up' }).click();
}

async function listIngredients(api, token) {
  const response = await api.get('/api/ingredients', { headers: { authorization: `Bearer ${token}` } });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).ingredients;
}

async function seedSoup(api, token) {
  return seedPantryItem(api, token, {
    name: 'E2E Scan Soup',
    brand: 'Soupco',
    barcode: SOUP_EAN,
    packageSize: '10.75 oz',
    caloriesPerServing: 80,
    price: 4.99,
    notes: 'keep me',
    productUrl: 'https://www.heb.com/e2e-soup',
  });
}

test.describe('Scan groceries', () => {
  test.beforeEach(async ({ signedInPage: page }) => {
    await stubProducts(page);
  });

  test('is reached from Items and shows the empty state', async ({ signedInPage: page }) => {
    await page.goto('/items');
    await page.getByRole('button', { name: 'Scan groceries' }).click();
    await expect(page).toHaveURL(/\/pantry\/scan$/);
    await expect(page.getByRole('heading', { name: 'Scan groceries' })).toBeVisible();
    await expect(page.getByText('Added this session (0)')).toBeVisible();
    await expect(page.getByText('Scan or type a barcode to add your first item.')).toBeVisible();
  });

  test('saves two different codes in a row', async ({ signedInPage: page, api, account }) => {
    await page.goto('/pantry/scan');

    await lookUp(page, OATS);
    let dialog = productDialog(page);
    await expect(dialog.getByLabel('Name')).toHaveValue('E2E Stub Oats');
    await dialog.getByRole('button', { name: 'Save to pantry' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.toast-success')).toContainText('Saved E2E Stub Oats.');
    await expect(page.getByText('Added this session (1)')).toBeVisible();
    await expect(page.getByLabel('Barcode')).toHaveValue('');
    await expect(page.getByLabel('Barcode')).toBeFocused();

    await lookUp(page, MUESLI);
    dialog = productDialog(page);
    await expect(dialog.getByLabel('Name')).toHaveValue('E2E Scan Muesli');
    await dialog.getByRole('button', { name: 'Save to pantry' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Added this session (2)')).toBeVisible();

    const rows = page.locator('.scan-session-item');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('E2E Scan Muesli');
    await expect(rows.nth(1)).toContainText('E2E Stub Oats');
    await expect(rows.first().getByRole('link', { name: 'Edit in pantry' })).toHaveAttribute('href', '/items');

    const saved = await listIngredients(api, account.token);
    expect(saved.map((i) => i.name).sort()).toEqual(['E2E Scan Muesli', 'E2E Stub Oats']);
    expect(saved.find((i) => i.name === 'E2E Stub Oats').barcode).toBe('09999999999994');

    await page.goto('/items');
    await expect(page.locator('.meal-card')).toHaveCount(2);
  });

  test('asks Already in your pantry for a code saved in its 13-digit form', async ({ signedInPage: page, api, account }) => {
    await seedSoup(api, account.token);
    await page.goto('/pantry/scan');

    await lookUp(page, SOUP_UPC);
    const prompt = page.getByRole('alertdialog', { name: 'Already in your pantry' });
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
    const seeded = await seedSoup(api, account.token);
    await page.goto('/pantry/scan');

    await lookUp(page, SOUP_UPC);
    await page.getByRole('button', { name: 'Update E2E Scan Soup' }).click();
    const dialog = productDialog(page);
    await expect(dialog.getByLabel('Calories')).toHaveValue('90');
    // The lookup has no package size, so the saved one is shown and kept.
    await expect(dialog.getByLabel('Package size')).toHaveValue('10.75 oz');
    await dialog.getByLabel('Calories').fill('95');
    await dialog.getByRole('button', { name: 'Save to pantry' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.toast-success')).toContainText('Saved E2E Scan Soup.');
    await expect(page.getByText('Added this session (1)')).toBeVisible();

    const items = (await listIngredients(api, account.token)).filter((i) => sameBarcode(i.barcode, SOUP_UPC));
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe(seeded.id);
    expect(items[0].price).toBe(4.99);
    expect(items[0].caloriesPerServing).toBe(95);
    expect(items[0].notes).toBe('keep me');
    expect(items[0].productUrl).toBe('https://www.heb.com/e2e-soup');
    expect(items[0].packageSize).toBe('10.75 oz');
  });

  test('Add as a new size leaves two items with that barcode', async ({ signedInPage: page, api, account }) => {
    await seedSoup(api, account.token);
    await page.goto('/pantry/scan');

    await lookUp(page, SOUP_UPC);
    await page.getByRole('button', { name: 'Add as a new size' }).click();
    const dialog = productDialog(page);
    await dialog.getByLabel('Package size').fill('22.6 oz');
    await dialog.getByRole('button', { name: 'Save to pantry' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Added this session (1)')).toBeVisible();

    const items = (await listIngredients(api, account.token)).filter((i) => sameBarcode(i.barcode, SOUP_UPC));
    expect(items).toHaveLength(2);
    expect(items.map((i) => i.packageSize).sort()).toEqual(['10.75 oz', '22.6 oz']);
  });

  test('offers Add by hand for an unknown code', async ({ signedInPage: page, api, account }) => {
    // Valid check digit, answered with status 0 by the stub.
    const unknown = '4006381333931';
    await page.goto('/pantry/scan');

    await lookUp(page, unknown);
    await expect(page.locator('.toast-error')).toContainText(`No product found for ${unknown}`);
    await page.getByRole('button', { name: 'Add by hand' }).click();
    const dialog = productDialog(page);
    await expect(dialog.getByLabel('Name')).toHaveValue('');
    await dialog.getByLabel('Name').fill('E2E Hand Pencil Snack');
    await dialog.getByRole('button', { name: 'Save to pantry' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Added this session (1)')).toBeVisible();

    const items = await listIngredients(api, account.token);
    expect(items).toHaveLength(1);
    expect(items[0].barcode).toBe('04006381333931');
  });

  test('old items with a 12-digit, junk or missing barcode do not break the page', async ({ signedInPage: page, api, account }) => {
    await seedPantryItem(api, account.token, { name: 'Old twelve', barcode: SOUP_UPC });
    await seedPantryItem(api, account.token, { name: 'Old junk', barcode: '123' });
    await seedPantryItem(api, account.token, { name: 'Old none', barcode: '' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/pantry/scan');

    await lookUp(page, MUESLI);
    await expect(productDialog(page)).toBeVisible();
    await productDialog(page).getByRole('button', { name: 'Cancel' }).click();

    await lookUp(page, SOUP_UPC);
    await expect(page.getByRole('alertdialog', { name: 'Already in your pantry' })).toContainText('Old twelve');
    expect(errors).toEqual([]);
  });

  test('fits a 390 px screen', async ({ signedInPage: page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/pantry/scan');
    await lookUp(page, OATS);
    const dialog = productDialog(page);
    await dialog.getByLabel('Name').fill('Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz');
    await dialog.getByRole('button', { name: 'Save to pantry' }).click();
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
