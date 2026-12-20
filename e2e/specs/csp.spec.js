import {
  test, expect, uniqueEmail, uniqueClientIp, TEST_PASSWORD, fillAndSettle,
  setOcrResult, uploadLabelImage, OCR_FULL_LABEL, TINY_PNG,
  confirmProduct, stubOats, stubProduct, OFF_PRODUCT,
} from '../fixtures.js';
import { fileURLToPath } from 'node:url';
import { installProductionCsp } from '../csp.js';
import { installCamera, ean13DataUrl } from '../camera.js';

const PHOTO_CODE = '9999999999994';
const BARCODE_PHOTO = fileURLToPath(new URL('../fixtures/barcode-ean13.png', import.meta.url));

/**
 * The app under the Content-Security-Policy from vercel.json.
 *
 * The dev server ignores vercel.json, so this is the only place a missing
 * origin shows up before production. The policy is the production one with
 * 'unsafe-inline' for the dev server's inline preamble and styles (see
 * e2e/csp.js). Recognition is stubbed here; ocr-real.spec.js loads the real
 * tesseract worker under the same policy.
 */

test.describe('content security policy', () => {
  test('registration, barcode lookup, barcode photo, camera scan and label scan run with no CSP violations', async ({ page, api, baseURL }) => {
    const { violations } = await installProductionCsp(page);
    // Force the ZXing WebAssembly reader, which Chromium on macOS would skip.
    await page.addInitScript(() => { delete window.BarcodeDetector; });
    // A fake camera showing the same EAN-13; init scripts apply from the next navigation.
    await installCamera(page, { image: ean13DataUrl() });
    const requested = [];
    page.on('request', (request) => requested.push(request.url()));
    // The lookup is a same-origin request to /api/product (the server asks
    // the product databases), so connect-src 'self' covers it.
    const code = await stubOats(api);
    // The photo reads as the fixture's code, so stub that one too.
    await stubProduct(api, 'off', PHOTO_CODE, { body: OFF_PRODUCT });
    await page.setExtraHTTPHeaders({ 'x-forwarded-for': uniqueClientIp() });

    await test.step('register and land on the dashboard', async () => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Create one' }).click();
      await fillAndSettle(page.getByLabel('Name'), 'CSP Person');
      await fillAndSettle(page.getByLabel('Email'), uniqueEmail());
      await fillAndSettle(page.getByLabel('Password'), TEST_PASSWORD);
      await page.getByRole('button', { name: 'Create Account' }).click();
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByText('CSP Person')).toBeVisible();
      expect(violations).toEqual([]);
    });

    await test.step('look up a barcode on the Items page', async () => {
      await page.goto('/items');
      await fillAndSettle(page.getByLabel('Barcode').first(), code);
      await page.getByRole('button', { name: 'Look up' }).click();
      await confirmProduct(page);
      await expect(page.getByText(/Found E2E Stub Oats/)).toBeVisible();
      await expect(page.getByLabel('Name', { exact: false }).first()).toHaveValue('E2E Stub Oats');
      expect(violations).toEqual([]);
    });

    await test.step('read a barcode photo with the self-hosted reader', async () => {
      await page.goto('/pantry');
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Scan a barcode photo' }).click();
      await (await chooser).setFiles(BARCODE_PHOTO);
      await expect(page.getByLabel('Barcode').first()).toHaveValue('9999999999994');
      await confirmProduct(page);
      await expect(page.getByText(/Found E2E Stub Oats/)).toBeVisible();

      // The .wasm comes from this site, never from a CDN.
      const origin = new URL(baseURL).origin;
      const wasm = requested.filter((url) => new URL(url).pathname.endsWith('.wasm'));
      expect(wasm.length, 'the .wasm was requested').toBeGreaterThan(0);
      for (const url of wasm) expect(new URL(url).origin).toBe(origin);
      expect(requested.filter((url) => /jsdelivr|unpkg/.test(url))).toEqual([]);
      expect(violations).toEqual([]);
    });

    await test.step('scan a barcode with the camera', async () => {
      await page.goto('/pantry');
      await page.getByRole('button', { name: 'Scan with camera' }).click();
      await expect(page.getByLabel('Barcode').first()).toHaveValue(PHOTO_CODE);
      await expect(page.getByRole('dialog', { name: 'Scan a barcode' })).toBeHidden();
      await confirmProduct(page);
      await expect(page.getByText(/Found E2E Stub Oats/)).toBeVisible();
      expect(violations).toEqual([]);
    });

    await test.step('show an https product image', async () => {
      // The product dialog shows images from Open Food Facts, UPCitemdb or a
      // retailer, so img-src allows any https host.
      await page.route('https://images.openfoodfacts.org/**', (route) =>
        route.fulfill({ contentType: 'image/png', body: TINY_PNG })
      );
      const loaded = await page.evaluate(() => new Promise((resolve) => {
        const img = document.createElement('img');
        img.alt = 'CSP product image';
        img.onload = () => resolve(img.naturalWidth > 0);
        img.onerror = () => resolve(false);
        img.src = 'https://images.openfoodfacts.org/images/products/999/front.png';
        document.body.appendChild(img);
      }));
      expect(loaded).toBe(true);
      expect(violations).toEqual([]);
    });

    await test.step('scan a label in a meal edit', async () => {
      await page.goto('/meal/new');
      await fillAndSettle(page.getByLabel('Meal Name'), 'CSP Meal');
      await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');
      await page.getByRole('button', { name: '+ Add Ingredient' }).click();
      await expect(page.getByLabel('Serving size', { exact: true })).toBeVisible();

      await setOcrResult(page, { text: OCR_FULL_LABEL });
      await uploadLabelImage(page);
      await expect(page.locator('.toast-success')).toBeVisible();
      await expect(page.getByLabel('Calories')).toHaveValue('170');
      expect(violations).toEqual([]);
    });
  });
});
