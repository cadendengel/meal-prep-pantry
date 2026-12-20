import { fileURLToPath } from 'node:url';
import {
  test, expect, fillAndSettle, productDialog, confirmProduct, TINY_PNG, stubProduct, OFF_PRODUCT,
} from '../fixtures.js';

/**
 * Reading a barcode from a photo with 'Scan a barcode photo'.
 *
 * BarcodeDetector is removed before the app loads, so the self-hosted ZXing
 * WebAssembly reader runs on every OS (Chromium on macOS has a native
 * detector). The native path is covered by src/utils/__tests__/barcodeScan.test.js.
 */

const BARCODE_PHOTO = fileURLToPath(new URL('../fixtures/barcode-ean13.png', import.meta.url));
const UPCE_PHOTO = fileURLToPath(new URL('../fixtures/barcode-upce.png', import.meta.url));
const NO_BARCODE = 'No barcode found in that photo. Try a sharper, closer photo, or type the number.';

/** Pick a file through the button, which proves it opens the hidden input. */
async function scanPhoto(scope, page, files) {
  const chooser = page.waitForEvent('filechooser');
  await scope.getByRole('button', { name: 'Scan a barcode photo' }).click();
  await (await chooser).setFiles(files);
}

test.describe('barcode photo', () => {
  test.beforeEach(async ({ page, api }) => {
    await stubProduct(api, 'off', '9999999999994', { body: OFF_PRODUCT });
    await page.addInitScript(() => { delete window.BarcodeDetector; });
  });

  test('fills the code from a photo and looks it up', async ({ signedInPage: page }) => {
    await page.goto('/pantry');
    await scanPhoto(page, page, BARCODE_PHOTO);

    // The field is cleared once the product is used, so check it while the
    // dialog is open.
    await expect(productDialog(page)).toBeVisible();
    await expect(productDialog(page).getByLabel('Name')).toHaveValue('E2E Stub Oats');
    await expect(page.getByLabel('Barcode').first()).toHaveValue('9999999999994');

    await confirmProduct(page);
    await expect(page.getByText(/Found E2E Stub Oats/)).toBeVisible();
    await expect(page.getByLabel('Name', { exact: false }).first()).toHaveValue('E2E Stub Oats');
    await expect(page.getByRole('button', { name: 'Scan a barcode photo' })).toBeEnabled();
  });

  test('reads a UPC-E photo as its 12-digit UPC-A and looks it up', async ({ signedInPage: page, api }) => {
    // UPC-E 04252614, the short code on cans and gum. The ZXing reader
    // returns it pre-expanded as 13 digits; the field gets the UPC-A.
    await page.goto('/pantry');
    await stubProduct(api, 'off', '0042100005264', { body: { ...OFF_PRODUCT, product: { ...OFF_PRODUCT.product, code: '0042100005264' } } });
    await scanPhoto(page, page, UPCE_PHOTO);

    await expect(productDialog(page)).toBeVisible();
    await expect(page.getByLabel('Barcode').first()).toHaveValue('042100005264');
  });

  test('fills the row it belongs to in a meal ingredient', async ({ signedInPage: page }) => {
    await page.goto('/meal/new');
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();
    const row = page.locator('.ingredient-row').first();
    await expect(row.getByLabel('Barcode')).toBeVisible();

    await scanPhoto(row, page, BARCODE_PHOTO);
    await expect(productDialog(page)).toBeVisible();
    await expect(row.getByLabel('Barcode')).toHaveValue('9999999999994');
    await confirmProduct(page);
    await expect(page.getByText(/Found E2E Stub Oats/)).toBeVisible();
  });

  test('No barcode in the photo says so', async ({ signedInPage: page }) => {
    await page.goto('/pantry');
    await scanPhoto(page, page, { name: 'plain.png', mimeType: 'image/png', buffer: TINY_PNG });

    await expect(page.locator('.toast-error')).toContainText(NO_BARCODE);
    await expect(page.getByLabel('Barcode').first()).toHaveValue('');
    await expect(productDialog(page)).toBeHidden();
    await expect(page.getByRole('button', { name: 'Scan a barcode photo' })).toBeEnabled();
  });

  test('says so when the reader cannot load', async ({ signedInPage: page }) => {
    await page.route('**/*.wasm*', (route) => route.abort());
    await page.goto('/pantry');
    await scanPhoto(page, page, BARCODE_PHOTO);

    await expect(page.locator('.toast-error'))
      .toContainText('The barcode reader could not load. Type the number instead.');
    await expect(page.getByLabel('Barcode').first()).toHaveValue('');
  });

  test("shows 'Reading...' and is disabled while decoding", async ({ signedInPage: page }) => {
    // Hold the .wasm back so the reading state can be seen.
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route('**/*.wasm*', async (route) => { await held; await route.continue(); });
    await page.goto('/pantry');
    await scanPhoto(page, page, BARCODE_PHOTO);

    const reading = page.getByRole('button', { name: 'Reading...' });
    await expect(reading).toBeVisible();
    await expect(reading).toBeDisabled();
    await expect(page.getByLabel('Barcode').first()).toBeDisabled();
    release();

    await expect(productDialog(page)).toBeVisible();
    await expect(page.getByLabel('Barcode').first()).toHaveValue('9999999999994');
  });

  test('typing still looks a code up', async ({ signedInPage: page }) => {
    await page.goto('/pantry');
    await fillAndSettle(page.getByLabel('Barcode').first(), '9999999999994');
    await page.getByRole('button', { name: 'Look up' }).click();
    await confirmProduct(page);
    await expect(page.getByText(/Found E2E Stub Oats/)).toBeVisible();
  });

  test('fits a 390 px screen without scrolling sideways', async ({ signedInPage: page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/pantry');
    await expect(page.getByRole('button', { name: 'Scan a barcode photo' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Look up' })).toBeVisible();

    // clientWidth, not innerWidth: see mobile.spec.js.
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth, `${overflow.scrollWidth} > ${overflow.clientWidth}`)
      .toBeLessThanOrEqual(overflow.clientWidth);
  });
});
