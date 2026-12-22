import {
  test, expect, fillAndSettle, TINY_PNG,
} from '../fixtures.js';
import { installProductionCsp } from '../csp.js';

/**
 * The real tesseract.js integration.
 *
 * The default npm run test:e2e skips it, because the rest of the OCR suite
 * needs tesseract.js stubbed. It runs when E2E_REAL_OCR=1, and CI does that
 * in its own step on every run. It takes under a minute, server startup
 * included.
 *
 * It loads the worker, core and language data from /tesseract/ on the app's
 * own origin. Without it nothing would notice if the tesseract.js API
 * changed, or if the worker stopped loading at all. It runs under the
 * production CSP from vercel.json (e2e/csp.js), so it also proves the worker,
 * wasm core and language data are allowed by that policy.
 *
 *   E2E_REAL_OCR=1 npm run test:e2e -- ocr-real.spec.js
 */

const REAL_OCR = process.env.E2E_REAL_OCR === '1';

test.describe('real OCR', () => {
  test.skip(!REAL_OCR, 'set E2E_REAL_OCR=1 to run against the real library');
  // Loading the core and language data and recognizing is slow.
  test.setTimeout(180000);

  /**
   * Render a nutrition label to a PNG.
   *
   * Crisply rendered text is the best case for OCR. This test is about
   * whether the library is wired up correctly, not about how it copes
   * with a bad photograph.
   *
   * @param {import('@playwright/test').Page} page - A page to render in
   * @returns {Promise<Buffer>} PNG bytes
   */
  async function renderLabel(page) {
    await page.setContent(`
      <body style="margin:0;background:#fff">
        <div style="width:520px;padding:32px;font:28px/1.6 Helvetica,Arial,sans-serif;color:#000">
          <div style="font-size:40px;font-weight:bold">Nutrition Facts</div>
          <div>Serving size 45 g</div>
          <div>Servings Per Container 8</div>
          <div style="font-size:36px;font-weight:bold">Calories 170</div>
          <div>Total Fat 3g</div>
          <div>Total Carbohydrate 29g</div>
          <div>Protein 6g</div>
        </div>
      </body>
    `);
    return page.locator('div').first().screenshot({ type: 'png' });
  }

  test('reads a clean label through the real library', async ({ signedInPage: page, browser }) => {
    const renderPage = await browser.newPage();
    const labelPng = await renderLabel(renderPage);
    await renderPage.close();

    // The scan must need nothing but the app itself: block jsDelivr, unpkg
    // and every other host. On the context, so the worker's requests are
    // caught too.
    const appOrigin = new URL(page.url()).origin;
    const aborted = [];
    await page.context().route('**/*', (route) => {
      const url = route.request().url();
      if (new URL(url).origin === appOrigin) return route.continue();
      aborted.push(url);
      return route.abort();
    });

    const { violations } = await installProductionCsp(page);
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Real OCR Meal');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();
    await expect(page.getByLabel('Serving size', { exact: true })).toBeVisible();

    await page.locator('.upload-section input[type="file"]').first().setInputFiles({
      name: 'label.png', mimeType: 'image/png', buffer: labelPng,
    });

    // Recognition, including loading the core and language data.
    await expect(page.locator('.toast-success, .toast-error')).toBeVisible({ timeout: 150000 });

    // Prove the real library ran. The stub records every call, so if the
    // alias were still in place this test would be quietly testing the
    // stub instead, which is the exact failure it exists to prevent.
    const stubCalls = await page.evaluate(() => window.__E2E_OCR_CALLS__);
    expect(stubCalls, 'the tesseract.js stub must not be aliased in for this test')
      .toBeUndefined();

    const failed = await page.locator('.toast-error').count();
    expect(failed, 'the real worker must load and recognize').toBe(0);

    // Calories is the largest text on a label and the most reliable read.
    // Asserting every field would make this a test of OCR accuracy rather
    // than of the integration.
    await expect(page.getByLabel('Calories')).toHaveValue('170');
    await expect(page.getByLabel('Protein (g)')).toHaveValue('6');

    expect(
      aborted.filter((url) => url.includes('tesseract')),
      'every OCR file must come from the app, not a third-party host',
    ).toEqual([]);

    expect(violations, 'the real OCR worker must load under the production CSP').toEqual([]);
  });

  test('gives a readable reason when the worker script is blocked', async ({ signedInPage: page }) => {
    // On the context, so the worker's own request is caught.
    await page.context().route('**/tesseract/worker.min.js', (route) => route.abort());

    await page.goto('/meal/new');
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();
    await page.locator('.upload-section input[type="file"]').first().setInputFiles({
      name: 'label.png', mimeType: 'image/png', buffer: TINY_PNG,
    });

    await expect(page.locator('.toast-error'))
      .toContainText('Could not process the image: the scanner could not load', { timeout: 60000 });
    await expect(page.locator('.spinner')).toHaveCount(0);
  });
});
