import {
  test, expect, productDialog, confirmProduct, stubProduct, OFF_PRODUCT,
} from '../fixtures.js';
import { installCamera, ean13DataUrl, trackStates } from '../camera.js';

/**
 * Scanning a barcode with the live camera ('Scan with camera').
 *
 * getUserMedia is replaced by a canvas stream (e2e/camera.js) showing the
 * EAN-13 fixture, or a plain white frame where no code must be found.
 * BarcodeDetector is removed so the ZXing reader runs on every OS, as in
 * barcode-scan.spec.js.
 */

const DENIED = 'Camera access was denied. Use Scan a barcode photo, or type the number.';
const NO_CAMERA = 'No camera found. Use Scan a barcode photo, or type the number.';

const scanner = (page) => page.getByRole('dialog', { name: 'Scan a barcode' });
const cameraButton = (scope) => scope.getByRole('button', { name: 'Scan with camera' });

/** Wait until the fake camera has handed out a live track. */
async function expectCameraLive(page) {
  await expect.poll(() => trackStates(page)).toContain('live');
}

async function expectAllStopped(page) {
  await expect.poll(async () => {
    const states = await trackStates(page);
    return states.length > 0 && states.every((s) => s === 'ended');
  }, { message: 'every camera track is stopped' }).toBe(true);
}

test.describe('camera scan', () => {
  test.beforeEach(async ({ page, api }) => {
    await stubProduct(api, 'off', '9999999999994', { body: OFF_PRODUCT });
    await page.addInitScript(() => { delete window.BarcodeDetector; });
  });

  test('finds the code, fills the field, looks it up, and the tracks end up stopped', async ({ signedInPage: page }) => {
    await installCamera(page, { image: ean13DataUrl() });
    await page.goto('/pantry');
    await cameraButton(page).click();

    await expect(productDialog(page)).toBeVisible();
    await expect(scanner(page)).toBeHidden();
    await expect(page.getByLabel('Barcode').first()).toHaveValue('9999999999994');
    await expectAllStopped(page);

    await confirmProduct(page);
    await expect(page.getByText(/Found E2E Stub Oats/)).toBeVisible();
    await expect(page.getByLabel('Name', { exact: false }).first()).toHaveValue('E2E Stub Oats');
  });

  test('Cancel closes the scanner and the tracks are stopped', async ({ signedInPage: page }) => {
    await installCamera(page);
    await page.goto('/pantry');
    await cameraButton(page).click();
    await expect(scanner(page)).toBeVisible();
    await expectCameraLive(page);
    // Focus starts on Cancel.
    await expect(scanner(page).getByRole('button', { name: 'Cancel' })).toBeFocused();

    await scanner(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(scanner(page)).toBeHidden();
    await expectAllStopped(page);
    await expect(page.getByLabel('Barcode').first()).toHaveValue('');
    await expect(productDialog(page)).toBeHidden();
    await expect(cameraButton(page)).toBeFocused();
  });

  test('Escape closes the scanner and the tracks are stopped', async ({ signedInPage: page }) => {
    await installCamera(page);
    await page.goto('/pantry');
    await cameraButton(page).click();
    await expectCameraLive(page);

    await page.keyboard.press('Escape');
    await expect(scanner(page)).toBeHidden();
    await expectAllStopped(page);
  });

  test('hiding the page closes the scanner and the tracks are stopped', async ({ signedInPage: page }) => {
    await installCamera(page);
    await page.goto('/pantry');
    await cameraButton(page).click();
    await expectCameraLive(page);

    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(scanner(page)).toBeHidden();
    await expectAllStopped(page);
  });

  test('leaving the page while the scanner is open stops the tracks', async ({ signedInPage: page }) => {
    await installCamera(page);
    await page.goto('/pantry');
    await cameraButton(page).click();
    await expectCameraLive(page);

    // A client-side route change unmounts BarcodeLookup with the scanner open.
    await page.evaluate(() => {
      window.history.pushState({}, '', '/dashboard');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(scanner(page)).toBeHidden();
    await expectAllStopped(page);
  });

  test('a denied camera says so and leaves typing and the photo usable', async ({ signedInPage: page }) => {
    await installCamera(page, { error: 'NotAllowedError' });
    await page.goto('/pantry');
    await cameraButton(page).click();

    await expect(page.locator('.toast-error')).toContainText(DENIED);
    await expect(scanner(page)).toBeHidden();
    await expect(page.getByLabel('Barcode').first()).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Scan a barcode photo' })).toBeEnabled();
    await expect(cameraButton(page)).toBeEnabled();
  });

  test('a SecurityError reads as denied too', async ({ signedInPage: page }) => {
    await installCamera(page, { error: 'SecurityError' });
    await page.goto('/pantry');
    await cameraButton(page).click();
    await expect(page.locator('.toast-error')).toContainText(DENIED);
  });

  test('No camera found says so', async ({ signedInPage: page }) => {
    await installCamera(page, { error: 'NotFoundError' });
    await page.goto('/pantry');
    await cameraButton(page).click();

    await expect(page.locator('.toast-error')).toContainText(NO_CAMERA);
    await expect(scanner(page)).toBeHidden();
    await expect(page.getByLabel('Barcode').first()).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Scan a barcode photo' })).toBeEnabled();
  });

  test('No camera for the rear-camera constraint (OverconstrainedError) says so', async ({ signedInPage: page }) => {
    await installCamera(page, { error: 'OverconstrainedError' });
    await page.goto('/pantry');
    await cameraButton(page).click();
    await expect(page.locator('.toast-error')).toContainText(NO_CAMERA);
  });

  test('an unsupported browser shows no camera button', async ({ signedInPage: page }) => {
    await installCamera(page, { noMediaDevices: true });
    await page.goto('/pantry');
    await expect(page.getByRole('button', { name: 'Scan a barcode photo' })).toBeVisible();
    expect(await page.evaluate(() => navigator.mediaDevices)).toBeUndefined();
    await expect(cameraButton(page)).toHaveCount(0);
  });

  test('fills the row it belongs to in a meal ingredient', async ({ signedInPage: page }) => {
    await installCamera(page, { image: ean13DataUrl() });
    await page.goto('/meal/new');
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();
    const rows = page.locator('.ingredient-row');
    await expect(rows).toHaveCount(2);

    await cameraButton(rows.nth(1)).click();
    await expect(productDialog(page)).toBeVisible();
    await expect(rows.nth(1).getByLabel('Barcode')).toHaveValue('9999999999994');
    await expect(rows.nth(0).getByLabel('Barcode')).toHaveValue('');
    await expectAllStopped(page);
  });

  test('the scanner fits a 390 px screen', async ({ signedInPage: page }) => {
    await installCamera(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/pantry');
    await expect(cameraButton(page)).toBeVisible();
    await cameraButton(page).click();
    await expectCameraLive(page);

    await expect(scanner(page).locator('video')).toBeVisible();
    await expect(scanner(page).getByRole('button', { name: 'Cancel' })).toBeInViewport();
    // clientWidth, not innerWidth: see mobile.spec.js.
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth, `${overflow.scrollWidth} vs ${overflow.clientWidth}`).toBe(overflow.clientWidth);
  });
});
