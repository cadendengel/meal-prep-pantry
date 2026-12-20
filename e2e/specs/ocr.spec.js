import {
  test, expect, seedPantryItem, setOcrResult, getOcrCalls, uploadLabelImage, OCR_FULL_LABEL, TINY_PNG, fillAndSettle,
  OFF_PRODUCT, confirmProduct, productDialog,
} from '../fixtures.js';

/**
 * Label scanning and the paste-text path that shares its parsing.
 *
 * Recognition itself is stubbed, because real OCR output varies with
 * fonts, lighting and compression and so cannot act as a regression
 * signal. Everything around it is real: file validation, the progress
 * indicator, parsing, applying values to the form, error handling and
 * worker cleanup.
 *
 * The real library is checked separately, by running the suite with
 * E2E_REAL_OCR=1.
 */

/** Add one blank ingredient row, expanded and ready to fill. */
async function addIngredientRow(page) {
  await page.goto('/meal/new');
  await fillAndSettle(page.getByLabel('Meal Name'), 'OCR Meal');
  await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');
  await page.getByRole('button', { name: '+ Add Ingredient' }).click();
  await expect(page.getByLabel('Serving size', { exact: true })).toBeVisible();
}

/**
 * Record the object URLs the page creates and releases from here on. The calls
 * still reach the browser, so the image loads or fails as it normally would.
 */
async function trackObjectUrls(page) {
  await page.evaluate(() => {
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    window.__objectUrls = { created: [], revoked: [] };
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      window.__objectUrls.created.push(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      window.__objectUrls.revoked.push(url);
      revoke(url);
    };
  });
}

const getObjectUrls = (page) => page.evaluate(() => window.__objectUrls);

test.describe('pasting nutrition text', () => {
  test('fills every field it can read', async ({ signedInPage: page }) => {
    await addIngredientRow(page);

    await fillAndSettle(page.getByLabel('Or paste the nutrition text'), OCR_FULL_LABEL);
    await page.getByRole('button', { name: 'Parse text' }).click();

    await expect(page.getByLabel('Serving size', { exact: true })).toHaveValue('45');
    await expect(page.getByLabel('Servings per container')).toHaveValue('8');
    await expect(page.getByLabel('Calories')).toHaveValue('170');
    await expect(page.getByLabel('Protein (g)')).toHaveValue('6');
    await expect(page.getByLabel('Carbs (g)')).toHaveValue('29');
    await expect(page.getByLabel('Fat (g)')).toHaveValue('3');
  });

  test('reports total fat, not the saturated fat beneath it', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await fillAndSettle(
      page.getByLabel('Or paste the nutrition text'),
      'Calories 150\nSaturated Fat 1.5g\nProtein 9g'
    );
    await page.getByRole('button', { name: 'Parse text' }).click();

    await expect(page.getByLabel('Calories')).toHaveValue('150');
    // Saturated fat must not land in the total fat field.
    await expect(page.getByLabel('Fat (g)')).toHaveValue('');
  });

  test('reads a fractional serving size', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await fillAndSettle(
      page.getByLabel('Or paste the nutrition text'),
      'Serving size 1/2 cup\nCalories 80\nProtein 2g'
    );
    await page.getByRole('button', { name: 'Parse text' }).click();

    await expect(page.getByLabel('Serving size', { exact: true })).toHaveValue('0.5');
    await expect(page.getByLabel('Unit')).toHaveValue('cup');
  });

  test('says so when the text holds no nutrition data', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await fillAndSettle(page.getByLabel('Or paste the nutrition text'), 'Ingredients: water, salt.');
    await page.getByRole('button', { name: 'Parse text' }).click();

    await expect(page.locator('.toast-error')).toContainText(/No nutrition values found/i);
    await expect(page.getByLabel('Calories')).toHaveValue('');
  });

  test('refuses an empty box', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await page.getByRole('button', { name: 'Parse text' }).click();
    await expect(page.locator('.toast-error')).toContainText(/Paste the nutrition text first/i);
  });

  test('clears the box after a successful parse', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    const box = page.getByLabel('Or paste the nutrition text');
    await fillAndSettle(box, OCR_FULL_LABEL);
    await page.getByRole('button', { name: 'Parse text' }).click();

    await expect(page.locator('.toast-success')).toBeVisible();
    await expect(box).toHaveValue('');
  });

  test('keeps the text when nothing could be parsed', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    const box = page.getByLabel('Or paste the nutrition text');
    await fillAndSettle(box, 'nothing useful here');
    await page.getByRole('button', { name: 'Parse text' }).click();

    // The text is kept so it can be corrected rather than retyped.
    await expect(box).toHaveValue('nothing useful here');
  });
});

test.describe('scanning a label image', () => {
  test('fills the fields from the recognized text', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { text: OCR_FULL_LABEL });

    await uploadLabelImage(page);

    await expect(page.locator('.toast-success')).toBeVisible();
    await expect(page.getByLabel('Calories')).toHaveValue('170');
    await expect(page.getByLabel('Protein (g)')).toHaveValue('6');
    await expect(page.getByLabel('Serving size', { exact: true })).toHaveValue('45');
  });

  test('shrinks a large photo to 2000 px on the longest side', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { text: OCR_FULL_LABEL });

    // Drawn in the browser, so no large binary fixture is committed.
    const base64 = await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(4000, 3000);
      canvas.getContext('2d').fillRect(0, 0, 4000, 3000);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.readAsDataURL(blob);
      });
    });
    await uploadLabelImage(page, { buffer: Buffer.from(base64, 'base64') });

    await expect(page.locator('.toast-success')).toBeVisible();
    await expect(page.getByLabel('Calories')).toHaveValue('170');
    expect(await getOcrCalls(page)).toContainEqual({ type: 'recognize', width: 2000, height: 1500 });
  });

  test('does not upscale a small image', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { text: OCR_FULL_LABEL });

    await uploadLabelImage(page);
    await expect(page.locator('.toast-success')).toBeVisible();

    // TINY_PNG is 2x2.
    expect(await getOcrCalls(page)).toContainEqual({ type: 'recognize', width: 2, height: 2 });
  });

  test('shows progress while it works, then stops',async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { text: OCR_FULL_LABEL, delayMs: 1500 });

    await uploadLabelImage(page);

    await expect(page.getByText(/Reading label/)).toBeVisible();
    await expect(page.locator('.spinner')).toBeVisible();

    await expect(page.locator('.toast-success')).toBeVisible();
    await expect(page.getByText(/Reading label/)).toHaveCount(0);
    await expect(page.locator('.spinner')).toHaveCount(0);
  });

  test('rejects a file that is not an image without starting a worker', async ({
    signedInPage: page,
  }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { text: OCR_FULL_LABEL });

    await uploadLabelImage(page, {
      name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello'),
    });

    await expect(page.locator('.toast-error')).toContainText(/not an image/i);
    expect(await getOcrCalls(page), 'no worker should be created').toEqual([]);
  });

  test('explains a scan that found nothing', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { text: 'blurry unreadable smudge' });

    await uploadLabelImage(page);

    await expect(page.locator('.toast-error'))
      .toContainText(/Could not read nutrition values/i);
    await expect(page.getByLabel('Calories')).toHaveValue('');
  });

  test('surfaces a recognition failure', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { throwOnRecognize: true, errorMessage: 'engine exploded' });

    await uploadLabelImage(page);

    await expect(page.locator('.toast-error')).toContainText(/engine exploded/);
  });

  test('surfaces a worker that will not start', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { throwOnCreate: true, errorMessage: 'no wasm here' });

    await uploadLabelImage(page);

    await expect(page.locator('.toast-error')).toContainText(/no wasm here/);
  });

  // The real library rejects with a plain string, or nothing at all, when its
  // worker script or a job fails.
  for (const { when, settings, reason } of [
    {
      when: 'the worker fails to load with a string',
      settings: { throwOnCreate: true, rejectWith: 'Uncaught NetworkError: importScripts failed' },
      reason: 'the scanner could not load',
    },
    {
      when: 'the worker fails to load with no reason',
      settings: { throwOnCreate: true, rejectWith: undefined },
      reason: 'the scanner could not load',
    },
    {
      when: 'recognition fails with a string',
      settings: { throwOnRecognize: true, rejectWith: 'RuntimeError: memory access out of bounds' },
      reason: 'the scanner could not read it',
    },
  ]) {
    test(`gives a readable reason when ${when}`, async ({ signedInPage: page }) => {
      await addIngredientRow(page);
      await setOcrResult(page, settings);

      await uploadLabelImage(page);

      await expect(page.locator('.toast-error'))
        .toContainText(`Could not process the image: ${reason}`);
      await expect(page.locator('.spinner')).toHaveCount(0);

      // The row is usable again: the next scan goes through.
      await setOcrResult(page, { text: OCR_FULL_LABEL });
      await uploadLabelImage(page);
      await expect(page.getByLabel('Calories')).toHaveValue('170');
    });
  }

  test('rejects a file that claims to be an image but is not', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { text: OCR_FULL_LABEL });
    await trackObjectUrls(page);

    // Correct MIME type, bytes that cannot decode. The image onerror path.
    await uploadLabelImage(page, {
      name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not really a png'),
    });

    await expect(page.locator('.toast-error')).toContainText('Could not process the image: Failed to load image');

    const { created, revoked } = await getObjectUrls(page);
    expect(created).toHaveLength(1);
    expect(revoked, 'the URL of an image that cannot decode is released').toEqual(created);
  });

  test('releases the image URL after a successful scan', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { text: OCR_FULL_LABEL });
    await trackObjectUrls(page);

    await uploadLabelImage(page);
    await expect(page.locator('.toast-success')).toBeVisible();

    const { created, revoked } = await getObjectUrls(page);
    expect(created).toHaveLength(1);
    expect(revoked).toEqual(created);
  });

  test('terminates the worker even when recognition fails', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { throwOnRecognize: true, errorMessage: 'boom' });

    await uploadLabelImage(page);
    await expect(page.locator('.toast-error')).toBeVisible();

    // A worker holds a WebAssembly instance and a thread. Leaking one per
    // failed scan degrades the tab.
    const calls = (await getOcrCalls(page)).map((c) => c.type);
    expect(calls, 'the worker must be terminated on the failure path').toContain('terminate');
  });

  test('terminates the worker on success too', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { text: OCR_FULL_LABEL });

    await uploadLabelImage(page);
    await expect(page.locator('.toast-success')).toBeVisible();

    const calls = (await getOcrCalls(page)).map((c) => c.type);
    expect(calls).toEqual(['createWorker', 'recognize', 'terminate']);
  });

  test('creates the worker with same-origin /tesseract/ paths', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { text: OCR_FULL_LABEL });

    await uploadLabelImage(page);
    await expect(page.locator('.toast-success')).toBeVisible();

    // The worker, core and language data come from this site, not a CDN.
    const prefix = `${new URL(page.url()).origin}/tesseract/`;
    const [created] = (await getOcrCalls(page)).filter((c) => c.type === 'createWorker');
    expect(created.workerPath).toBe(`${prefix}worker.min.js`);
    expect(created.corePath.startsWith(prefix), created.corePath).toBe(true);
    expect(created.langPath.startsWith(prefix), created.langPath).toBe(true);
  });

  test('loads the OCR library only when a label is scanned', async ({ signedInPage: page }) => {
    const requested = [];
    page.on('request', (request) => {
      if (request.url().includes('tesseract')) requested.push(request.url());
    });

    // A full navigation, so every module loads again under the listener.
    await addIngredientRow(page);
    expect(requested, 'opening the meal editor must not load tesseract').toEqual([]);

    await setOcrResult(page, { text: OCR_FULL_LABEL });
    await uploadLabelImage(page);

    await expect.poll(() => requested.length, 'the scan loads tesseract').toBeGreaterThan(0);
    await expect(page.getByLabel('Calories')).toHaveValue('170');
  });

  test('accepts a dragged image', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { text: OCR_FULL_LABEL });

    // Build a DataTransfer holding the file, then drop it on the zone.
    const dataTransfer = await page.evaluateHandle(async (bytes) => {
      const dt = new DataTransfer();
      const file = new File([new Uint8Array(bytes)], 'dropped.png', { type: 'image/png' });
      dt.items.add(file);
      return dt;
    }, Array.from(TINY_PNG));

    const zone = page.locator('.upload-section').first();
    await zone.dispatchEvent('dragenter', { dataTransfer });
    await expect(page.getByText('Drop the image here')).toBeVisible();
    await zone.dispatchEvent('drop', { dataTransfer });

    await expect(page.locator('.toast-success')).toBeVisible();
    await expect(page.getByLabel('Calories')).toHaveValue('170');
  });

  test('keeps values the scan did not find', async ({ signedInPage: page }) => {
    await addIngredientRow(page);

    // Typed by hand first.
    await fillAndSettle(page.getByLabel('Price per container'), '4.25');
    // Exact, because the meal also has a Notes field.
    await fillAndSettle(page.getByLabel('Notes', { exact: true }), 'from the corner shop');

    await setOcrResult(page, { text: 'Calories 200\nProtein 10g' });
    await uploadLabelImage(page);
    await expect(page.locator('.toast-success')).toBeVisible();

    // The scan fills what it read and leaves everything else alone.
    await expect(page.getByLabel('Calories')).toHaveValue('200');
    await expect(page.getByLabel('Price per container')).toHaveValue('4.25');
    await expect(page.getByLabel('Notes', { exact: true })).toHaveValue('from the corner shop');
  });

  test('a scanned ingredient saves', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { text: OCR_FULL_LABEL });
    await uploadLabelImage(page);
    await expect(page.locator('.toast-success')).toBeVisible();

    await fillAndSettle(page.getByLabel('Ingredient 1 name'), 'Scanned Oats');
    await fillAndSettle(page.getByLabel('Amount used (g)'), '60');

    const save = page.waitForResponse(
      (r) => r.url().includes('/api/meals') && r.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Save Meal' }).click();
    expect((await save).status()).toBe(201);
  });
});

/**
 * A scan or lookup takes seconds. Its result must land on the row as it is
 * then, not as it was when the scan started.
 */
test.describe('editing the row while a result is on its way', () => {
  test('keeps text typed during a label scan', async ({ signedInPage: page }) => {
    await addIngredientRow(page);
    await setOcrResult(page, { text: OCR_FULL_LABEL, delayMs: 3000 });
    await uploadLabelImage(page);
    await expect(page.getByText(/Reading label/)).toBeVisible();

    await fillAndSettle(page.getByLabel('Ingredient 1 name'), 'Granola');
    await fillAndSettle(page.getByLabel('Price per container'), '4.99');
    await fillAndSettle(page.getByLabel('Notes', { exact: true }), 'typed during scan');
    // Still scanning, so all of that was typed before the result landed.
    await expect(page.getByText(/Reading label/)).toBeVisible();

    await expect(page.locator('.toast-success')).toBeVisible();
    await expect(page.getByLabel('Ingredient 1 name')).toHaveValue('Granola');
    await expect(page.getByLabel('Price per container')).toHaveValue('4.99');
    await expect(page.getByLabel('Notes', { exact: true })).toHaveValue('typed during scan');
    await expect(page.getByLabel('Serving size', { exact: true })).toHaveValue('45');
    await expect(page.getByLabel('Calories')).toHaveValue('170');
    await expect(page.getByLabel('Protein (g)')).toHaveValue('6');
    await expect(page.getByLabel('Carbs (g)')).toHaveValue('29');
    await expect(page.getByLabel('Fat (g)')).toHaveValue('3');
  });

  test('keeps the price typed during a barcode lookup, and takes the confirmed name', async ({ signedInPage: page }) => {
    // Registered after the fixture's route, so it takes priority.
    await page.route('**/world.openfoodfacts.org/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await route.fulfill({ json: OFF_PRODUCT });
    });
    await addIngredientRow(page);
    await fillAndSettle(page.getByLabel('Barcode'), '9999999999994');
    await page.getByRole('button', { name: 'Look up' }).click();
    const busy = page.getByRole('button', { name: 'Looking up...' });
    await expect(busy).toBeVisible();

    await fillAndSettle(page.getByLabel('Ingredient 1 name'), 'My oats');
    await fillAndSettle(page.getByLabel('Price per container'), '3.50');
    await expect(busy).toBeVisible();

    await confirmProduct(page);
    await expect(page.locator('.toast-success')).toBeVisible();
    await expect(page.getByLabel('Calories')).toHaveValue('150');
    // The user just confirmed the product's name in the dialog.
    await expect(page.getByLabel('Ingredient 1 name')).toHaveValue('E2E Stub Oats');
    await expect(page.getByLabel('Price per container')).toHaveValue('3.50');
  });

  test('drops the result when the row is deleted during a scan', async ({ signedInPage: page }) => {
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await addIngredientRow(page);
    await setOcrResult(page, { text: OCR_FULL_LABEL, delayMs: 3000 });
    await uploadLabelImage(page);
    await expect(page.getByText(/Reading label/)).toBeVisible();

    await page.getByRole('button', { name: 'Delete ingredient 1' }).click();
    const empty = page.getByText('No ingredients yet. Add one from your pantry, or create a new one.');
    await expect(empty).toBeVisible();
    // The scan is still running: it has not reached the end of its work.
    expect((await getOcrCalls(page)).map((c) => c.type)).not.toContain('terminate');

    // The worker is terminated right after the result has been applied.
    // Poll quickly: a success toast would close 5 seconds after it showed.
    await expect.poll(async () => (await getOcrCalls(page)).map((c) => c.type), { intervals: [50] }).toContain('terminate');
    await expect(empty).toBeVisible();
    await expect(page.locator('.ingredient-row')).toHaveCount(0);
    await expect(page.locator('.toast-error')).toHaveCount(0);
    // Give a toast time to show if it were going to; success toasts close
    // after 5 seconds, so this must stay well below that.
    await page.waitForTimeout(1000);
    // Counted once: toHaveCount(0) would retry until the toast closes and pass.
    expect(await page.locator('.toast-success').count()).toBe(0);
    await expect(page.locator('.ingredient-row')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  // The Open Food Facts response arrives after a delay, so the row can be
  // changed while the lookup runs.
  const delayOffResponse = async (page) => {
    let answered = false;
    await page.route('**/world.openfoodfacts.org/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      // Before fulfilling, so the one second wait below starts as the result lands.
      answered = true;
      await route.fulfill({ json: OFF_PRODUCT });
    });
    return () => answered;
  };

  test('shows no success message when the row is deleted during a barcode lookup', async ({ signedInPage: page }) => {
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const hasAnswered = await delayOffResponse(page);

    await addIngredientRow(page);
    await fillAndSettle(page.getByLabel('Barcode'), '9999999999994');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page.getByRole('button', { name: 'Looking up...' })).toBeVisible();

    await page.getByRole('button', { name: 'Delete ingredient 1' }).click();
    await expect(page.locator('.ingredient-row')).toHaveCount(0);

    await expect.poll(hasAnswered, { intervals: [50] }).toBe(true);
    await page.waitForTimeout(1000);
    // Counted once: toHaveCount(0) would retry until the toast closes and pass.
    expect(await page.locator('.toast-success').count()).toBe(0);
    expect(await page.getByRole('dialog').count()).toBe(0);
    await expect(page.locator('.ingredient-row')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  // The lookup lives in the row's body, so collapsing the row ends it; the
  // product dialog needs the user, so the result is dropped rather than
  // applied unseen.
  test('drops the result when the row is collapsed during a barcode lookup', async ({ signedInPage: page }) => {
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const hasAnswered = await delayOffResponse(page);

    await addIngredientRow(page);
    await fillAndSettle(page.getByLabel('Barcode'), '9999999999994');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page.getByRole('button', { name: 'Looking up...' })).toBeVisible();

    await page.getByRole('button', { name: 'Collapse ingredient 1' }).click();
    await expect(page.getByRole('button', { name: 'Expand ingredient 1' })).toBeVisible();

    await expect.poll(hasAnswered, { intervals: [50] }).toBe(true);
    await page.waitForTimeout(1000);
    // Counted once: toHaveCount(0) would retry until the toast closes and pass.
    expect(await page.locator('.toast-success').count()).toBe(0);
    expect(await productDialog(page).count()).toBe(0);

    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    await expect(page.getByLabel('Calories')).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Look up' })).toBeEnabled();
    expect(pageErrors).toEqual([]);
  });
});
