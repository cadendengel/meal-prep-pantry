import { test, expect, seedMeal, seedPantryItem, fillAndSettle } from '../fixtures.js';

test.describe('settings', () => {
  test('saves macro targets and applies them elsewhere', async ({
    signedInPage: page, api, account,
  }) => {
    await seedMeal(api, account.token, {
      name: 'Goal Check', servingsPerMeal: 1,
      ingredients: [{
        id: 'g1', name: 'Protein Source', servingSizeQuantity: 100, servingSizeUnit: 'g',
        caloriesPerServing: 400, proteinPerServing: 50, carbsPerServing: 0, fatPerServing: 0,
        servingsUsed: 1, price: null, productUrl: '',
      }],
    });

    await page.goto('/settings');
    // Confirm the profile finished loading before typing into the form.
    await expect(page.getByLabel('Display name')).toHaveValue('E2E User');
    await fillAndSettle(page.getByLabel('Daily calories'), '2000');
    await fillAndSettle(page.getByLabel('Daily protein (g)'), '100');

    // These are controlled inputs. Reading the value back confirms React
    // has committed the state that the save handler will read, rather than
    // racing it and sending an empty target.
    await expect(page.getByLabel('Daily calories')).toHaveValue('2000');
    await expect(page.getByLabel('Daily protein (g)')).toHaveValue('100');

    const request = page.waitForRequest(
      (r) => r.url().includes('/api/user/profile') && r.method() === 'PUT'
    );
    const save = page.waitForResponse(
      (r) => r.url().includes('/api/user/profile') && r.request().method() === 'PUT'
    );
    await page.getByRole('button', { name: 'Save settings' }).click();

    // Assert on what was actually sent, so a stale value is reported here
    // rather than as a puzzling empty field after the reload.
    const sent = JSON.parse((await request).postData());
    // The client sends the raw input string; the server coerces it.
    expect(Number(sent.targets.protein), 'the typed target must reach the server').toBe(100);
    expect((await save).status()).toBe(200);

    // Persisted across a reload.
    await page.reload();
    await expect(page.getByLabel('Daily protein (g)')).toHaveValue('100');

    await page.goto('/dashboard');
    await expect(page.locator('.meal-card', { hasText: 'Goal Check' }))
      .toContainText('50% of protein goal');
  });

  test('a late first profile answer does not overwrite a typed target', async ({
    signedInPage: page,
  }) => {
    // React.StrictMode mounts Settings twice in dev, so two profile GETs run.
    // Hold the first one until after the user typed, then answer it with a
    // different protein target.
    let getCount = 0;
    let releaseFirst;
    const firstHeld = new Promise((resolve) => { releaseFirst = resolve; });
    let firstAnswered;
    const firstDone = new Promise((resolve) => { firstAnswered = resolve; });
    const putBodies = [];

    await page.route('**/api/user/profile', async (route) => {
      const request = route.request();
      if (request.method() === 'PUT') {
        putBodies.push(JSON.parse(request.postData()));
        return route.continue();
      }
      getCount += 1;
      if (getCount > 1) return route.continue();
      const response = await route.fetch();
      const body = await response.json();
      await firstHeld;
      await route.fulfill({
        response,
        json: { ...body, user: { ...body.user, targets: { ...body.user.targets, protein: 999 } } },
      });
      firstAnswered();
    });

    await page.goto('/settings');
    // The form appears once the latest (second) load has answered.
    await expect(page.getByLabel('Display name')).toHaveValue('E2E User');
    await fillAndSettle(page.getByLabel('Daily protein (g)'), '100');
    await expect(page.getByLabel('Daily protein (g)')).toHaveValue('100');

    // Now let the stale answer (protein 999) arrive, and give React time to
    // apply it if it were going to.
    releaseFirst();
    await firstDone;
    await page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 200)));
    }));
    await expect(page.getByLabel('Daily protein (g)')).toHaveValue('100');

    const save = page.waitForResponse(
      (r) => r.url().includes('/api/user/profile') && r.request().method() === 'PUT'
    );
    await page.getByRole('button', { name: 'Save settings' }).click();
    expect((await save).status()).toBe(200);
    expect(putBodies).toHaveLength(1);
    expect(Number(putBodies[0].targets.protein), 'the typed target must reach the server').toBe(100);
  });

  test('rejects a target that is not a number', async ({ signedInPage: page }) => {
    await page.goto('/settings');
    // The field is type=number, so the browser refuses letters outright.
    await fillAndSettle(page.getByLabel('Daily protein (g)'), '-5');
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.locator('.toast-error')).toBeVisible();
  });

  test('renames the account and updates the header', async ({ signedInPage: page }) => {
    await page.goto('/settings');
    // The profile loads asynchronously. Waiting for the loaded value keeps
    // the fetch from landing on top of what the test types.
    await expect(page.getByLabel('Display name')).toHaveValue('E2E User');
    await fillAndSettle(page.getByLabel('Display name'), 'Renamed Person');

    // Wait on the request rather than on a toast, so a slow save reads as
    // slow rather than as a missing element.
    const request = page.waitForRequest(
      (r) => r.url().includes('/api/user/profile') && r.method() === 'PUT'
    );
    const save = page.waitForResponse(
      (r) => r.url().includes('/api/user/profile') && r.request().method() === 'PUT'
    );
    await page.getByRole('button', { name: 'Save settings' }).click();

    expect(JSON.parse((await request).postData()).name,
      'the typed name must reach the server').toBe('Renamed Person');
    expect((await save).status()).toBe(200);

    await expect(page.locator('.user-name')).toContainText('Renamed Person');
  });

  test('exports every meal as CSV and as JSON', async ({ signedInPage: page, api, account }) => {
    await seedMeal(api, account.token, { name: 'Exportable One' });
    await seedMeal(api, account.token, { name: 'Exportable Two' });
    await page.goto('/settings');

    const readDownload = async (stream) =>
      new Promise((resolve, reject) => {
        let text = '';
        stream.on('data', (c) => { text += c; });
        stream.on('end', () => resolve(text));
        stream.on('error', reject);
      });

    const csvPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const csv = await csvPromise;
    expect(csv.suggestedFilename()).toMatch(/^meals-\d{4}-\d{2}-\d{2}\.csv$/);
    const csvText = await readDownload(await csv.createReadStream());
    expect(csvText).toContain('Exportable One');
    expect(csvText).toContain('Exportable Two');

    const jsonPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export JSON' }).click();
    const json = await jsonPromise;
    expect(json.suggestedFilename()).toMatch(/^meals-\d{4}-\d{2}-\d{2}\.json$/);
    const parsed = JSON.parse(await readDownload(await json.createReadStream()));
    expect(parsed.mealCount).toBe(2);
    // The internal owner id must not travel with an export.
    expect(parsed.meals[0]).not.toHaveProperty('userId');
  });

  test('never shows a blank form when the profile fails to load', async ({
    signedInPage: page, api, account,
  }) => {
    await api.put('/api/user/profile', {
      headers: { authorization: `Bearer ${account.token}` },
      data: { targets: { protein: 180 } },
    });

    // A failed load must not render an empty form. Saving one would write
    // empty targets over the stored ones.
    await page.route('**/api/user/profile', (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ status: 500, json: { error: 'Internal server error' } })
        : route.continue()
    );

    await page.goto('/settings');

    await expect(page.getByRole('button', { name: 'Save settings' })).toHaveCount(0);
    await expect(page.locator('.error-message')).toBeVisible();

    // Recovering restores the real values.
    await page.unroute('**/api/user/profile');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByLabel('Daily protein (g)')).toHaveValue('180');
  });

  const targetLabels = ['Daily calories', 'Daily protein (g)', 'Daily carbs (g)', 'Daily fat (g)'];

  test('loads a fresh account with no targets as empty fields, also at 390 px', async ({
    signedInPage: page,
  }) => {
    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await page.goto('/settings');
      await expect(page.getByLabel('Display name')).toHaveValue('E2E User');
      for (const label of targetLabels) {
        await expect(page.getByLabel(label, { exact: true })).toHaveValue('');
        await page.getByLabel(label, { exact: true }).scrollIntoViewIfNeeded();
        await expect(page.getByLabel(label, { exact: true })).toBeInViewport({ ratio: 1 });
      }
      await expect(page.getByText('Loading settings...')).toHaveCount(0);
      await expect(page.locator('.toast-error')).toHaveCount(0);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow, `the form must fit ${viewport.width} px without sideways scrolling`).toBe(0);
    }
  });

  test('loads a profile answer with no targets object as empty fields', async ({
    signedInPage: page,
  }) => {
    // Records saved by older versions may come back without targets at all.
    await page.route('**/api/user/profile', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const response = await route.fetch();
      const body = await response.json();
      const { targets, ...user } = body.user;
      expect(targets, 'the stub must remove a real targets object').toBeTruthy();
      return route.fulfill({ response, json: { ...body, user } });
    });

    await page.goto('/settings');
    await expect(page.getByLabel('Display name')).toHaveValue('E2E User');
    for (const label of targetLabels) {
      await expect(page.getByLabel(label, { exact: true })).toHaveValue('');
    }
    await expect(page.locator('.error-message')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Save settings' })).toBeVisible();
  });

  test('refuses to export when there is nothing to export', async ({ signedInPage: page }) => {
    await page.goto('/settings');
    let downloads = 0;
    page.on('download', () => { downloads += 1; });
    for (const name of ['Export CSV', 'Export JSON', 'Export items CSV']) {
      await page.getByRole('button', { name }).click();
      await expect(page.locator('.toast-error').last()).toContainText('There is nothing to export yet.');
      await expect(page.getByRole('button', { name })).toBeEnabled();
    }
    expect(downloads).toBe(0);
  });

  test.describe('pantry export', () => {
    const readDownload = (stream) =>
      new Promise((resolve, reject) => {
        let text = '';
        stream.on('data', (c) => { text += c; });
        stream.on('end', () => resolve(text));
        stream.on('error', reject);
      });

    const download = async (page, name) => {
      const pending = page.waitForEvent('download');
      await page.getByRole('button', { name }).click();
      const file = await pending;
      return { file, text: await readDownload(await file.createReadStream()) };
    };

    test('exports a pantry-only account as JSON', async ({ signedInPage: page, api, account }) => {
      await seedPantryItem(api, account.token, { name: 'Pantry Alpha', barcode: '1111111111111' });
      await seedPantryItem(api, account.token, { name: 'Pantry Beta', barcode: '2222222222222' });
      await page.goto('/settings');

      const { file, text } = await download(page, 'Export JSON');
      expect(file.suggestedFilename()).toMatch(/^meals-\d{4}-\d{2}-\d{2}\.json$/);
      const parsed = JSON.parse(text);
      expect(parsed.mealCount).toBe(0);
      expect(parsed.meals).toEqual([]);
      expect(parsed.pantryCount).toBe(2);
      expect(parsed.itemCount).toBe(2);
      expect(parsed.items).toHaveLength(parsed.pantry.length);
      for (const item of parsed.items) expect(item).not.toHaveProperty('userId');
      expect(parsed.pantry.map((p) => p.name).sort()).toEqual(['Pantry Alpha', 'Pantry Beta']);
      for (const item of parsed.pantry) expect(item).not.toHaveProperty('userId');
      await expect(page.locator('.toast-success')).toContainText('Exported 0 meals and 2 pantry items.');
      await expect(page.locator('.toast-error')).toHaveCount(0);
    });

    test('exports meals and pantry together in the JSON', async ({
      signedInPage: page, api, account,
    }) => {
      await seedMeal(api, account.token, { name: 'Both One' });
      await seedMeal(api, account.token, { name: 'Both Two' });
      await seedPantryItem(api, account.token, { name: 'Both Pantry' });
      await page.goto('/settings');

      const { text } = await download(page, 'Export JSON');
      const parsed = JSON.parse(text);
      expect(parsed.mealCount).toBe(2);
      expect(parsed.pantryCount).toBe(1);
      await expect(page.locator('.toast-success')).toContainText('Exported 2 meals and 1 pantry item.');
    });

    test('exports the items as CSV', async ({ signedInPage: page, api, account }) => {
      await seedPantryItem(api, account.token, { name: 'Export Oats, rolled', price: 4.99, packageSize: '18 oz' });
      await page.goto('/settings');

      const { file, text } = await download(page, 'Export items CSV');
      expect(file.suggestedFilename()).toMatch(/^items-\d{4}-\d{2}-\d{2}\.csv$/);
      expect(text.split(/\r?\n/)[0]).toMatch(/^ID,Name,Brand,Barcode,Package size,Serving Size/);
      expect(text).toContain('"Export Oats, rolled"');
      expect(text).toContain('4.99');
      expect(text).toContain('18 oz');
      await expect(page.locator('.toast-success')).toContainText('Exported 1 item.');
    });

    test('exports two items as items-{date}.csv with their ids first', async ({
      signedInPage: page, api, account,
    }) => {
      await seedPantryItem(api, account.token, { name: 'Item One' });
      await seedPantryItem(api, account.token, { name: 'Item Two' });
      await page.goto('/settings');

      await expect(page.getByRole('button', { name: 'Export items CSV' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Export pantry CSV' })).toHaveCount(0);
      const { file, text } = await download(page, 'Export items CSV');
      const today = new Date().toISOString().slice(0, 10);
      expect(file.suggestedFilename()).toBe(`items-${today}.csv`);
      const lines = text.split(/\r?\n/).filter(Boolean);
      expect(lines).toHaveLength(3);
      for (const line of lines.slice(1)) expect(line).toMatch(/^[^,]+,Item (One|Two),/);
      await expect(page.locator('.toast-success')).toContainText('Exported 2 items.');
    });

    test('points a pantry-only account at the pantry button from Export CSV', async ({
      signedInPage: page, api, account,
    }) => {
      await seedPantryItem(api, account.token, { name: 'Lonely Pantry Item' });
      await page.goto('/settings');
      let downloads = 0;
      page.on('download', () => { downloads += 1; });

      await page.getByRole('button', { name: 'Export CSV' }).click();
      await expect(page.locator('.toast-error')).toContainText(
        'You have no meals to export yet. Use Export items CSV for your items.'
      );
      await expect(page.getByRole('button', { name: 'Export CSV' })).toBeEnabled();
      expect(downloads).toBe(0);
    });

    test('an empty pantry refuses the pantry CSV but meals still export', async ({
      signedInPage: page, api, account,
    }) => {
      await seedMeal(api, account.token, { name: 'Meal Without Pantry' });
      await page.goto('/settings');

      await page.getByRole('button', { name: 'Export items CSV' }).click();
      await expect(page.locator('.toast-error')).toContainText(
        'Your items list is empty, so there is nothing to export.'
      );
      await expect(page.getByRole('button', { name: 'Export items CSV' })).toBeEnabled();

      const { text } = await download(page, 'Export CSV');
      expect(text).toContain('Meal Without Pantry');
    });

    test('a failed pantry fetch exports nothing', async ({ signedInPage: page, api, account }) => {
      await seedMeal(api, account.token, { name: 'Fetch Failure Meal' });
      await page.route('**/api/ingredients', (route) =>
        route.fulfill({ status: 500, json: { error: 'Internal server error' } })
      );
      await page.goto('/settings');
      let downloads = 0;
      page.on('download', () => { downloads += 1; });

      await page.getByRole('button', { name: 'Export JSON' }).click();
      await expect(page.locator('.toast-error')).toBeVisible();
      for (const name of ['Export CSV', 'Export JSON', 'Export items CSV']) {
        await expect(page.getByRole('button', { name })).toBeEnabled();
      }
      expect(downloads).toBe(0);
    });

    test('an old-shaped pantry item exports without null or undefined', async ({
      signedInPage: page, api, account,
    }) => {
      await seedPantryItem(api, account.token, {
        name: 'Old Rice', servingSizeUnit: 'g', brand: undefined, barcode: undefined,
        price: undefined, productUrl: undefined, notes: undefined,
      });
      await page.goto('/settings');

      const { text } = await download(page, 'Export items CSV');
      const lines = text.split(/\r?\n/).filter(Boolean);
      expect(lines.some((line) => /^[^,]*,Old Rice,/.test(line))).toBe(true);
      expect(text).not.toContain('null');
      expect(text).not.toContain('undefined');
    });

    test('shows the new intro and keeps three buttons inside a 390 px screen', async ({
      signedInPage: page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/settings');

      await expect(page.getByText(
        'Download every meal and pantry item. CSV opens in a spreadsheet (one file for meals, one for the pantry). JSON keeps the full structure of both.',
        { exact: true }
      )).toBeVisible();
      for (const name of ['Export CSV', 'Export JSON', 'Export items CSV']) {
        const button = page.getByRole('button', { name });
        await expect(button).toBeVisible();
        const box = await button.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(390);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    });
  });
});
