import {
  test, expect, uniqueEmail, uniqueClientIp, TEST_PASSWORD, fillAndSettle, OFF_PRODUCT,
  setOcrResult, uploadLabelImage, OCR_FULL_LABEL, TINY_PNG,
  confirmProduct,
} from '../fixtures.js';
import { installProductionCsp } from '../csp.js';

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
  test('registration, barcode lookup and label scan run with no CSP violations', async ({ page }) => {
    const { violations } = await installProductionCsp(page);
    // The request still goes to world.openfoodfacts.org, so connect-src is
    // checked before the stub answers.
    await page.route('**/world.openfoodfacts.org/**', (route) =>
      route.fulfill({ json: OFF_PRODUCT })
    );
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
      await fillAndSettle(page.getByLabel('Barcode').first(), '9999999999994');
      await page.getByRole('button', { name: 'Look up' }).click();
      await confirmProduct(page);
      await expect(page.getByText(/Found E2E Stub Oats/)).toBeVisible();
      await expect(page.getByLabel('Name', { exact: false }).first()).toHaveValue('E2E Stub Oats');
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
