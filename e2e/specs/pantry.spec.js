import {
  test, expect, seedPantryItem, seedMeal, PANTRY_ITEM, OFF_PRODUCT, fillAndSettle, uniqueClientIp,
  confirmProduct, stubProduct, stubOats, uniqueGtin, openItems,
} from '../fixtures.js';

test.describe('pantry', () => {
  test('saves an ingredient and lists it', async ({ signedInPage: page }) => {
    await openItems(page);
    await expect(page.getByText('Nothing saved yet')).toBeVisible();

    await fillAndSettle(page.getByLabel('Name', { exact: false }).first(), '  Rolled Oats  ');
    await fillAndSettle(page.getByLabel('Brand'), 'Testbrand');
    await fillAndSettle(page.getByLabel('Serving size', { exact: true }), '40');
    await fillAndSettle(page.getByLabel('Calories'), '150');
    await fillAndSettle(page.getByLabel('Protein (g)'), '5');
    await page.getByRole('button', { name: 'Add item', exact: true }).click();

    await expect(page.getByText(/Saved Rolled Oats/)).toBeVisible();
    // The name is trimmed on the way in.
    await expect(page.getByRole('heading', { name: 'Rolled Oats', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Your items \(1\)/ })).toBeVisible();
  });

  test('fills the form from a barcode lookup', async ({ signedInPage: page, api }) => {
    const code = await stubOats(api);
    const requested = [];
    page.on('request', (request) => requested.push(request.url()));
    await openItems(page);

    await fillAndSettle(page.getByLabel('Barcode').first(), code);
    await page.getByRole('button', { name: 'Look up' }).click();
    await confirmProduct(page);

    // The toast names the database the server found the product in.
    await expect(page.locator('.toast-success')).toContainText(
      'Found E2E Stub Oats in Open Food Facts. Check the numbers before saving.'
    );
    await expect(page.getByLabel('Name', { exact: false }).first()).toHaveValue('E2E Stub Oats');
    // Only the first brand is kept.
    await expect(page.getByLabel('Brand')).toHaveValue('Stubbco');
    await expect(page.getByLabel('Calories')).toHaveValue('150');
    await expect(page.getByLabel('Serving size', { exact: true })).toHaveValue('40');
    // The lookup saves the barcode in its 14-digit GTIN form.
    await expect(page.locator('#pantry-barcode')).toHaveValue(`0${code}`);

    // The browser asks only the app's own server, never a product database.
    expect(requested.filter((url) => /openfoodfacts\.org/.test(url))).toEqual([]);
    expect(requested.filter((url) => url.includes(`/api/product?gtin=0${code}`))).toHaveLength(1);
  });

  test('reports a wrong check digit without asking the server', async ({ signedInPage: page }) => {
    let requests = 0;
    page.on('request', (request) => {
      if (request.url().includes('/api/product')) requests += 1;
    });
    await openItems(page);

    await fillAndSettle(page.getByLabel('Barcode').first(), '9999999999993');
    await page.getByRole('button', { name: 'Look up' }).click();

    await expect(page.locator('.toast-error')).toContainText(
      'The check digit of 9999999999993 is wrong. Check the number on the package and try again.'
    );
    await page.waitForTimeout(500);
    expect(requests).toBe(0);
    expect(await page.getByText(/No product found/).count()).toBe(0);
    expect(await page.getByText(/Found E2E Stub Oats/).count()).toBe(0);
  });

  test('saves a Package size and shows it on the card, also after a reload', async ({ signedInPage: page }) => {
    await openItems(page);

    await fillAndSettle(page.getByLabel('Name', { exact: false }).first(), 'Oats');
    await fillAndSettle(page.getByLabel('Package size'), '  18 oz ');
    await page.getByRole('button', { name: 'Add item', exact: true }).click();
    await expect(page.getByText(/Saved Oats/)).toBeVisible();

    const card = page.locator('.meal-card').filter({ has: page.getByRole('heading', { name: 'Oats', exact: true }) });
    await expect(card.getByText('Package: 18 oz', { exact: true })).toBeVisible();

    await page.reload();
    await expect(card.getByText('Package: 18 oz', { exact: true })).toBeVisible();
    await card.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByLabel('Package size')).toHaveValue('18 oz');
  });

  test('a lookup without a package size leaves the Package size as typed', async ({ signedInPage: page, api }) => {
    const code = await stubOats(api);
    await openItems(page);

    await fillAndSettle(page.getByLabel('Package size'), '18 oz');
    await fillAndSettle(page.getByLabel('Barcode').first(), code);
    await page.getByRole('button', { name: 'Look up' }).click();
    await confirmProduct(page);
    await expect(page.getByText(/Found E2E Stub Oats/)).toBeVisible();
    await expect(page.getByLabel('Package size')).toHaveValue('18 oz');
    await page.getByRole('button', { name: 'Add item', exact: true }).click();
    await expect(page.getByText(/Saved E2E Stub Oats/)).toBeVisible();
  });

  test('an item saved without packageSize shows no Package line and opens with it empty', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token, { name: 'Old Rice' });
    await openItems(page);

    await expect(page.getByRole('heading', { name: 'Old Rice', exact: true })).toBeVisible();
    await expect(page.getByText(/Package:/)).toHaveCount(0);

    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByLabel('Package size')).toHaveValue('');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText(/Updated Old Rice/)).toBeVisible();
    await expect(page.getByText(/Package:/)).toHaveCount(0);
  });

  test('says the product databases could not be reached when Open Food Facts does not answer', async ({
    signedInPage: page, api,
  }) => {
    // Slower than the server's 5-second limit per source, so the server
    // gives up and answers reason 'unavailable'.
    const code = uniqueGtin();
    await stubProduct(api, 'off', code, { body: { ...OFF_PRODUCT, product: { ...OFF_PRODUCT.product, code } }, delayMs: 8000 });
    await openItems(page);

    await fillAndSettle(page.getByLabel('Barcode').first(), code);
    await page.getByRole('button', { name: 'Look up' }).click();

    await expect(page.locator('.toast-error')).toContainText(
      'The product databases could not be reached. Try again, or enter the values by hand.',
      { timeout: 15_000 }
    );
    await expect(page.getByRole('button', { name: 'Look up' })).toBeEnabled();
    expect(await page.getByText(/No product found/).count()).toBe(0);
  });

  test('says no product was found for a code no database knows', async ({ signedInPage: page }) => {
    // Not programmed in the stub, so every source answers 404.
    const code = uniqueGtin();
    await openItems(page);

    await fillAndSettle(page.getByLabel('Barcode').first(), code);
    await page.getByRole('button', { name: 'Look up' }).click();

    await expect(page.locator('.toast-error')).toContainText(
      `No product found for ${code}. Enter the values by hand, or scan the label.`
    );
    await expect(page.getByRole('button', { name: 'Look up' })).toBeEnabled();
  });

  test('refuses a barcode that is not a barcode', async ({ signedInPage: page }) => {
    await openItems(page);
    await fillAndSettle(page.getByLabel('Barcode').first(), '123');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page.locator('.toast-error')).toContainText(/8 to 14 digits/);

    await fillAndSettle(page.getByLabel('Barcode').first(), '1234567890');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page.locator('.toast-error').filter({ hasText: 'Enter a barcode of 8, 12, 13 or 14 digits.' }))
      .toBeVisible();
  });

  test('warns about a product URL that is not http', async ({ signedInPage: page }) => {
    await openItems(page);
    await fillAndSettle(page.getByLabel('Product URL'), 'javascript:alert(1)');
    await expect(page.locator('.field-hint-error')).toBeVisible();

    await fillAndSettle(page.getByLabel('Name', { exact: false }).first(), 'Bad URL Item');
    await page.getByRole('button', { name: 'Add item', exact: true }).click();
    await expect(page.locator('.toast-error')).toContainText(/http/);
  });

  test('edits a saved ingredient', async ({ signedInPage: page, api, account }) => {
    await seedPantryItem(api, account.token);
    await openItems(page);

    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('heading', { name: 'Edit item' })).toBeVisible();
    await fillAndSettle(page.getByLabel('Calories'), '275');
    await page.getByRole('button', { name: 'Save changes' }).click();

    await expect(page.getByText(/Updated/)).toBeVisible();
    await expect(page.getByText('275 cal', { exact: false })).toBeVisible();
  });

  test('keeps the saved list in name order after load, add, rename and reload', async ({
    signedInPage: page, api, account,
  }) => {
    for (const name of ['Zucchini', 'apple', 'Bread']) {
      await seedPantryItem(api, account.token, { name });
    }
    const order = () => page.locator('.meal-card h3').allTextContents();

    await openItems(page);
    await expect(page.getByRole('heading', { name: /Your items \(3\)/ })).toBeVisible();
    await expect.poll(order).toEqual(['apple', 'Bread', 'Zucchini']);

    // Renaming moves the card to its sorted place without a reload.
    await page.locator('.meal-card').filter({
      has: page.getByRole('heading', { name: 'Zucchini', exact: true }),
    }).getByRole('button', { name: 'Edit' }).click();
    await fillAndSettle(page.getByLabel('Name', { exact: false }).first(), 'avocado');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText(/Updated avocado/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Add an item' })).toBeVisible();
    await expect.poll(order).toEqual(['apple', 'avocado', 'Bread']);

    await page.reload();
    await expect(page.getByRole('heading', { name: /Your items \(3\)/ })).toBeVisible();
    await expect.poll(order).toEqual(['apple', 'avocado', 'Bread']);
  });

  test('deletes only after the confirmation is accepted', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token);
    await openItems(page);

    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();

    // Backing out must leave the ingredient alone.
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('heading', { name: PANTRY_ITEM.name })).toBeVisible();

    await page.getByRole('button', { name: 'Delete' }).click();
    // The dialog opens once the meals using the item are loaded.
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('Nothing saved yet')).toBeVisible();
  });

  test('searches by name and by brand', async ({ signedInPage: page, api, account }) => {
    await seedPantryItem(api, account.token, { name: 'Almond Butter', brand: 'Nutco' });
    await seedPantryItem(api, account.token, { name: 'Brown Rice', brand: 'Grainco' });
    await openItems(page);

    const search = page.getByLabel('Search items');
    await fillAndSettle(search, 'almond');
    await expect(page.getByRole('heading', { name: 'Almond Butter' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Brown Rice' })).toHaveCount(0);

    await fillAndSettle(search, 'grainco');
    await expect(page.getByRole('heading', { name: 'Brown Rice' })).toBeVisible();

    await fillAndSettle(search, 'nothing matches this');
    await expect(page.getByText('No match for that search')).toBeVisible();
  });

  test('keeps one account out of another account pantry', async ({ page, api, account }) => {
    await seedPantryItem(api, account.token, { name: 'Private Item' });

    // A second, unrelated account.
    const other = await api.post('/api/auth/register', {
      headers: { 'x-forwarded-for': uniqueClientIp() },
      data: { name: 'Other', email: `other-${Date.now()}@example.invalid`, password: 'e2e-password-123' },
    });
    const { token, user } = await other.json();

    await page.goto('/');
    await page.evaluate(([t, u]) => {
      localStorage.setItem('token', t);
      localStorage.setItem('user', JSON.stringify(u));
    }, [token, user]);

    await openItems(page);
    await expect(page.getByText('Nothing saved yet')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Private Item' })).toHaveCount(0);
  });
  test.describe('Already in your items', () => {
    const auth = (token) => ({ headers: { authorization: `Bearer ${token}` } });
    const list = async (api, token) =>
      (await (await api.get('/api/ingredients', auth(token))).json()).ingredients;
    const dialog = (page) => page.getByRole('alertdialog', { name: 'Already in your items' });
    const add = (page) => page.getByRole('button', { name: 'Add item', exact: true }).click();
    const fillForm = async (page, { name, barcode, calories }) => {
      await fillAndSettle(page.getByLabel('Name', { exact: false }).first(), name);
      if (barcode) await fillAndSettle(page.locator('#pantry-barcode'), barcode);
      if (calories) await fillAndSettle(page.getByLabel('Calories'), calories);
    };

    test('asks with same barcode when the 12-digit form of a saved 13-digit barcode is added', async ({
      signedInPage: page, api, account,
    }) => {
      await seedPantryItem(api, account.token, { name: 'Cola', barcode: '0036000291452' });
      await openItems(page);
      await fillForm(page, { name: 'Cola Zero', barcode: '036000291452' });
      await add(page);

      await expect(dialog(page)).toBeVisible();
      await expect(dialog(page)).toContainText('"Cola"');
      await expect(dialog(page)).toContainText('same barcode');
      await expect(dialog(page)).toContainText('"Cola" is already in your items (same barcode). Update it with these values, or add this as a separate item?');
      expect(await list(api, account.token)).toHaveLength(1);
    });

    test('opens the form only after every slow list answer has arrived', async ({
      signedInPage: page, api, account,
    }) => {
      await seedPantryItem(api, account.token, { name: 'Cola', barcode: '0036000291452' });
      // The first answer is held 1 second and each later one 1 second longer.
      let asked = 0;
      let answered = 0;
      await page.route('**/api/ingredients', async (route) => {
        if (route.request().method() !== 'GET') return route.continue();
        asked += 1;
        const holdMs = asked * 1000;
        const response = await route.fetch();
        await new Promise((resolve) => setTimeout(resolve, holdMs));
        answered += 1;
        return route.fulfill({ response });
      });

      await openItems(page);
      expect(asked).toBeGreaterThan(0);
      expect(answered).toBe(asked);

      await fillForm(page, { name: 'Cola', barcode: '036000291452' });
      await add(page);

      await expect(dialog(page)).toBeVisible();
      expect(await list(api, account.token)).toHaveLength(1);
    });

    test('asks with same name when oats is added and Oats is saved without a barcode', async ({
      signedInPage: page, api, account,
    }) => {
      await seedPantryItem(api, account.token, { name: 'Oats', barcode: '' });
      await openItems(page);
      await fillForm(page, { name: 'oats' });
      await add(page);

      await expect(dialog(page)).toBeVisible();
      await expect(dialog(page)).toContainText('"Oats"');
      await expect(dialog(page)).toContainText('same name');
      await expect(dialog(page)).toContainText('"Oats" is already in your items (same name). Update it with these values, or add this as a separate item?');
      expect(await list(api, account.token)).toHaveLength(1);
    });

    test('saves a second item with no prompt when the different barcode belongs to another product', async ({
      signedInPage: page, api, account,
    }) => {
      await seedPantryItem(api, account.token, { name: 'Oats', barcode: '8888888888888' });
      await openItems(page);
      await fillForm(page, { name: 'Oats', barcode: '9999999999994' });
      await add(page);

      await expect(page.getByText('Saved Oats.')).toBeVisible();
      expect(await dialog(page).count()).toBe(0);
      expect(await list(api, account.token)).toHaveLength(2);
    });

    test('Update changes the matched item with the form values and keeps its old price', async ({
      signedInPage: page, api, account,
    }) => {
      const seeded = await seedPantryItem(api, account.token, {
        name: 'Cola', barcode: '0036000291452', price: 2.5, caloriesPerServing: 100, brand: 'Fizzco',
      });
      await openItems(page);
      await fillForm(page, { name: 'Cola', barcode: '036000291452', calories: '120' });
      await add(page);

      const put = page.waitForResponse((r) => r.url().includes('/api/ingredient?id=') && r.request().method() === 'PUT');
      await dialog(page).getByRole('button', { name: 'Update Cola' }).click();
      expect((await put).status()).toBe(200);
      await expect(page.getByText('Updated Cola.')).toBeVisible();
      await expect(dialog(page)).toHaveCount(0);

      const items = await list(api, account.token);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ id: seeded.id, caloriesPerServing: 120, price: 2.5, brand: 'Fizzco' });
      await expect(page.getByRole('heading', { name: /Your items \(1\)/ })).toBeVisible();
      await expect(page.getByLabel('Calories')).toHaveValue('');
    });

    test('Add anyway saves a second item', async ({ signedInPage: page, api, account }) => {
      await seedPantryItem(api, account.token, { name: 'Cola', barcode: '0036000291452' });
      await openItems(page);
      await fillForm(page, { name: 'Cola', barcode: '036000291452' });
      await add(page);

      const post = page.waitForResponse((r) => r.url().endsWith('/api/ingredients') && r.request().method() === 'POST');
      await dialog(page).getByRole('button', { name: 'Add anyway' }).click();
      expect((await post).status()).toBe(201);
      await expect(page.getByText('Saved Cola.')).toBeVisible();
      expect(await list(api, account.token)).toHaveLength(2);
      await expect(page.getByRole('heading', { name: /Your items \(2\)/ })).toBeVisible();
    });

    test('Cancel saves nothing and keeps the form filled', async ({ signedInPage: page, api, account }) => {
      await seedPantryItem(api, account.token, { name: 'Cola', barcode: '0036000291452' });
      await openItems(page);
      await fillForm(page, { name: 'Cola Zero', barcode: '036000291452', calories: '120' });
      const writes = [];
      page.on('request', (r) => { if (r.url().includes('/api/ingredient') && r.method() !== 'GET') writes.push(r.url()); });
      await add(page);

      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
      await expect(page.getByLabel('Name', { exact: false }).first()).toHaveValue('Cola Zero');
      await expect(page.locator('#pantry-barcode')).toHaveValue('036000291452');
      await expect(page.getByLabel('Calories')).toHaveValue('120');
      expect(writes).toEqual([]);
      expect(await list(api, account.token)).toHaveLength(1);
    });

    /** Every POST that adds an item. */
    const recordAdds = (page) => {
      const adds = [];
      page.on('request', (r) => {
        if (r.url().endsWith('/api/ingredients') && r.method() === 'POST') adds.push(r.url());
      });
      return adds;
    };

    test('cannot add while the list is still loading, then asks', async ({
      signedInPage: page, api, account,
    }) => {
      await seedPantryItem(api, account.token, { name: 'Oats', barcode: '' });
      let release;
      const held = new Promise((resolve) => { release = resolve; });
      await page.route('**/api/ingredients', async (route) => {
        if (route.request().method() === 'GET') await held;
        await route.continue();
      });
      const adds = recordAdds(page);
      const button = page.getByRole('button', { name: 'Add item', exact: true });

      await page.goto('/items');
      await expect(page.getByText('Loading items...')).toBeVisible();
      await fillForm(page, { name: 'oats' });
      await expect(button).toBeDisabled();
      // Enter submits a form through its button, so it must do nothing too.
      await page.locator('#pantry-name').press('Enter');

      release();
      await add(page);

      await expect(dialog(page)).toContainText('same name');
      expect(adds).toEqual([]);
      expect(await list(api, account.token)).toHaveLength(1);
    });

    test('loads the list again before adding when it failed to load', async ({
      signedInPage: page, api, account,
    }) => {
      await seedPantryItem(api, account.token, { name: 'Oats', barcode: '' });
      let down = true;
      await page.route('**/api/ingredients', (route) => (
        down && route.request().method() === 'GET'
          ? route.fulfill({ status: 500, json: { error: 'E2E list is down' } })
          : route.continue()
      ));
      const adds = recordAdds(page);

      await page.goto('/items');
      await expect(page.locator('.toast-error').first()).toContainText('E2E list is down');
      await fillForm(page, { name: 'oats' });

      // Still down: nothing is saved, because a duplicate cannot be ruled out.
      const retry = page.waitForResponse(
        (r) => r.url().endsWith('/api/ingredients') && r.request().method() === 'GET'
      );
      await add(page);
      await retry;
      await expect(page.getByRole('button', { name: 'Add item', exact: true })).toBeEnabled();

      down = false;
      await add(page);

      await expect(dialog(page)).toContainText('same name');
      await expect(page.getByRole('heading', { name: /Your items \(1\)/ })).toBeVisible();
      expect(adds).toEqual([]);
      expect(await list(api, account.token)).toHaveLength(1);
    });
  });

  test.describe('density (weight of 1 cup)', () => {
    const auth = (token) => ({ headers: { authorization: `Bearer ${token}` } });
    const pantryList = async (api, token) =>
      (await (await api.get('/api/ingredients', auth(token))).json()).ingredients;
    const card = (page, name) => page.locator('.meal-card').filter({
      has: page.getByRole('heading', { name, exact: true }),
    });

    test('saves a typed cup weight, shows it, and edits or clears it', async ({
      signedInPage: page, api, account,
    }) => {
      await openItems(page);
      const cupField = page.getByLabel('Weight of 1 cup (g)');
      await expect(page.getByText('Lets grams and cups of this ingredient convert. Leave empty if unknown.')).toBeVisible();

      await fillAndSettle(page.getByLabel('Name', { exact: false }).first(), 'Flour');
      await fillAndSettle(cupField, '125');
      await page.getByRole('button', { name: 'Add item', exact: true }).click();
      await expect(page.getByText(/Saved Flour/)).toBeVisible();
      await expect(card(page, 'Flour')).toContainText('1 cup ≈ 125 g');

      let [saved] = await pantryList(api, account.token);
      expect(saved.density).toBeCloseTo(0.5283, 4);
      expect(saved).not.toHaveProperty('cupWeight');

      await card(page, 'Flour').getByRole('button', { name: 'Edit' }).click();
      await expect(cupField).toHaveValue('125');

      await fillAndSettle(cupField, '120');
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByText(/Updated Flour/)).toBeVisible();
      await expect(card(page, 'Flour')).toContainText('1 cup ≈ 120 g');

      await card(page, 'Flour').getByRole('button', { name: 'Edit' }).click();
      await expect(cupField).toHaveValue('120');
      await fillAndSettle(cupField, '');
      const save = page.waitForResponse((r) => r.url().includes('/api/ingredient') && r.request().method() === 'PUT');
      await page.getByRole('button', { name: 'Save changes' }).click();
      expect((await save).status()).toBe(200);
      await expect(card(page, 'Flour')).not.toContainText('1 cup ≈');
      [saved] = await pantryList(api, account.token);
      expect(saved.density).toBeNull();
    });

    test('opens and saves an item saved before densities existed', async ({
      signedInPage: page, api, account,
    }) => {
      await seedPantryItem(api, account.token);
      await openItems(page);
      await expect(card(page, PANTRY_ITEM.name)).toBeVisible();
      await expect(card(page, PANTRY_ITEM.name)).not.toContainText('1 cup ≈');

      await page.getByRole('button', { name: 'Edit' }).click();
      await expect(page.getByLabel('Weight of 1 cup (g)')).toHaveValue('');
      await fillAndSettle(page.getByLabel('Calories'), '200');
      const save = page.waitForResponse((r) => r.url().includes('/api/ingredient') && r.request().method() === 'PUT');
      await page.getByRole('button', { name: 'Save changes' }).click();
      const response = await save;
      expect(response.status()).toBe(200);
      expect((await response.json()).ingredient.density).toBeNull();
      await expect(card(page, PANTRY_ITEM.name)).not.toContainText('1 cup ≈');
    });

    test('refuses a negative cup weight and names the field', async ({ signedInPage: page, api, account }) => {
      await openItems(page);
      await fillAndSettle(page.getByLabel('Name', { exact: false }).first(), 'Negative');
      await fillAndSettle(page.getByLabel('Weight of 1 cup (g)'), '-5');
      await page.getByRole('button', { name: 'Add item', exact: true }).click();
      await expect(page.locator('.toast-error')).toContainText('Weight of 1 cup (g)');
      expect(await pantryList(api, account.token)).toEqual([]);
    });

    test('saves a cup weight of 0 as no density', async ({ signedInPage: page, api, account }) => {
      await openItems(page);
      await fillAndSettle(page.getByLabel('Name', { exact: false }).first(), 'Zero Cup');
      await fillAndSettle(page.getByLabel('Weight of 1 cup (g)'), '0');
      const save = page.waitForResponse((r) => r.url().includes('/api/ingredient') && r.request().method() === 'POST');
      await page.getByRole('button', { name: 'Add item', exact: true }).click();
      expect((await save).status()).toBe(201);
      await expect(page.getByText('Saved Zero Cup.')).toBeVisible();
      await expect(card(page, 'Zero Cup')).toBeVisible();
      await expect(card(page, 'Zero Cup')).not.toContainText('1 cup ≈');
      const saved = (await pantryList(api, account.token)).find((i) => i.name === 'Zero Cup');
      expect(saved.density).toBeNull();
    });

    test('shows no stray 0 on the card of an item with serving size 0', async ({
      signedInPage: page, api, account,
    }) => {
      await seedPantryItem(api, account.token, { name: 'Zero Serving', servingSizeQuantity: 0, price: null });
      await seedPantryItem(api, account.token, { name: 'Real Serving', servingSizeQuantity: 32 });
      await openItems(page);
      const meta = card(page, 'Zero Serving').locator('.meal-meta');
      await expect(meta).toContainText('g F');
      const text = (await meta.innerText()).trim();
      expect(text).not.toMatch(/0$/);
      expect(text).not.toContain('g F0');
      expect(text).not.toContain('per 0');
      await expect(card(page, 'Real Serving').locator('.meal-meta')).toContainText('per 32 g');
    });

    test('fills the cup weight from the barcode lookup', async ({ signedInPage: page, api }) => {
      const code = await stubOats(api, {
        product_name: 'E2E Stub Milk',
        serving_size: '1 cup (240 ml)',
        serving_quantity: 228,
        serving_quantity_unit: 'g',
      });
      await openItems(page);
      await fillAndSettle(page.getByLabel('Barcode').first(), code);
      await page.getByRole('button', { name: 'Look up' }).click();
      await confirmProduct(page);
      await expect(page.getByText(/Found E2E Stub Milk/)).toBeVisible();
      await expect(page.getByLabel('Weight of 1 cup (g)')).toHaveValue('224.8');
    });

    test('leaves the cup weight empty when the lookup has no density', async ({ signedInPage: page, api }) => {
      const code = await stubOats(api);
      await openItems(page);
      await fillAndSettle(page.getByLabel('Barcode').first(), code);
      await page.getByRole('button', { name: 'Look up' }).click();
      await confirmProduct(page);
      await expect(page.getByText(/Found E2E Stub Oats/)).toBeVisible();
      await expect(page.getByLabel('Weight of 1 cup (g)')).toHaveValue('');
    });

    test('copies the density into a meal ingredient added from the pantry', async ({
      signedInPage: page, api, account,
    }) => {
      await seedPantryItem(api, account.token, { name: 'Flour', density: 0.5283 });
      await page.goto('/meal/new');
      await fillAndSettle(page.getByLabel('Meal Name'), 'Density Meal');
      await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');
      await page.getByRole('button', { name: 'Add items' }).click();
      await page.getByRole('checkbox').first().check();
      await page.getByRole('button', { name: /Add 1 to meal/ }).click();
      await fillAndSettle(page.getByLabel('Amount used', { exact: true }), '50');

      const saveRequest = page.waitForResponse(
        (r) => r.url().includes('/api/meals') && r.request().method() === 'POST'
      );
      await page.getByRole('button', { name: 'Save Meal' }).click();
      expect((await saveRequest).status()).toBe(201);

      const { meals } = await (await api.get('/api/meals', auth(account.token))).json();
      expect(meals[0].ingredients[0].density).toBe(0.5283);
    });

    test('shows the cup weight on a meal ingredient added from the pantry', async ({
      signedInPage: page, api, account,
    }) => {
      await seedPantryItem(api, account.token, { name: 'Sugar', density: 0.5 });
      await page.goto('/meal/new');
      await page.getByRole('button', { name: 'Add items' }).click();
      await page.getByRole('checkbox').first().check();
      await page.getByRole('button', { name: /Add 1 to meal/ }).click();
      // A row added from items shows the item's cup weight as text.
      const cupWeight = page.locator('.item-values dt', { hasText: 'Weight of 1 cup (g)' })
        .locator('xpath=following-sibling::dd[1]');
      await expect(cupWeight).toHaveText('118.3');
    });

    test('fits a phone', async ({ signedInPage: page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openItems(page);
      const label = page.locator('label[for="pantry-cupWeight"]');
      const field = page.getByLabel('Weight of 1 cup (g)');
      await field.scrollIntoViewIfNeeded();
      for (const el of [label, field]) {
        const box = await el.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(390);
      }
      const widths = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      expect(widths[0]).toBe(widths[1]);
    });
  });
});

/**
 * Older versions let the pantry store any unit. The API now refuses one, so
 * these tests rewrite a real response to stand in for such a record.
 */
test.describe('serving units', () => {
  const auth = (token) => ({ headers: { authorization: `Bearer ${token}` } });

  async function withUnknownUnit(page, url, pick) {
    await page.route(url, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const response = await route.fetch();
      const body = await response.json();
      pick(body).servingSizeUnit = 'bucket';
      return route.fulfill({ response, json: body });
    });
  }

  test('the API refuses an unknown unit and writes nothing', async ({ api, account }) => {
    const item = await seedPantryItem(api, account.token);
    const data = { ...PANTRY_ITEM, name: 'Changed', servingSizeUnit: 'bucket' };

    const created = await api.post('/api/ingredients', { ...auth(account.token), data });
    expect(created.status()).toBe(400);
    expect((await created.json()).error).toContain('servingSizeUnit must be one of');

    const updated = await api.put(`/api/ingredient?id=${item.id}`, { ...auth(account.token), data });
    expect(updated.status()).toBe(400);

    const list = (await (await api.get('/api/ingredients', auth(account.token))).json()).ingredients;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: PANTRY_ITEM.name, servingSizeUnit: 'g' });
  });

  test('adds an item stored with an unknown unit to a meal that saves', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token);
    await withUnknownUnit(page, '**/api/ingredients', (body) => body.ingredients[0]);

    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Old Unit Meal');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');
    await page.getByRole('button', { name: 'Add items' }).click();
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: /Add 1 to meal/ }).click();

    const save = page.waitForResponse(
      (r) => r.url().includes('/api/meals') && r.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Save Meal' }).click();
    const response = await save;
    expect(response.status()).toBe(201);
    // The row is sent with a unit the API accepts. The response resolves the
    // linked row from the stored item, which holds 'g'.
    expect(response.request().postDataJSON().ingredients[0].servingSizeUnit).toBe('serving');
  });

  test('opens an item stored with an unknown unit as serving and saves it', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token);
    await withUnknownUnit(page, '**/api/ingredients', (body) => body.ingredients[0]);

    await openItems(page);
    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByLabel('Unit', { exact: true })).toHaveValue('serving');

    const save = page.waitForResponse(
      (r) => r.url().includes('/api/ingredient') && r.request().method() === 'PUT'
    );
    await page.getByRole('button', { name: 'Save changes' }).click();
    const response = await save;
    expect(response.status()).toBe(200);
    expect(response.request().postDataJSON().servingSizeUnit).toBe('serving');
  });

  test('saves a meal row holding an unknown unit to the pantry', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token);
    await withUnknownUnit(page, '**/api/meal?id=*', (body) => body.meal.ingredients[0]);

    await page.goto(`/meal/${meal.id}/edit`);
    const save = page.waitForResponse(
      (r) => r.url().includes('/api/ingredients') && r.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    await page.getByRole('button', { name: 'Save to items' }).click();
    const response = await save;
    expect(response.status()).toBe(201);
    expect((await response.json()).ingredient.servingSizeUnit).toBe('serving');
  });
});

test.describe('save to pantry from a meal row', () => {
  const auth = (token) => ({ headers: { authorization: `Bearer ${token}` } });

  /** Every write to the pantry API, as 'METHOD url'. */
  function recordPantryWrites(page) {
    const writes = [];
    page.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if ((pathname === '/api/ingredients' || pathname === '/api/ingredient') && request.method() !== 'GET') {
        writes.push(`${request.method()} ${request.url()}`);
      }
    });
    return writes;
  }

  /**
   * Open a meal saved before rows were linked: its row records the item it
   * was copied from (sourceIngredientId) but has no itemId, so it stays
   * editable and offers 'Save to items'. A row added with 'Add items' now is
   * linked and has no such button.
   */
  async function openUnlinkedRow(page, api, account, item) {
    const meal = await seedMeal(api, account.token, {
      ingredients: [{
        id: 'seed-1',
        name: item.name,
        sourceIngredientId: item.id,
        servingSizeQuantity: item.servingSizeQuantity,
        servingSizeUnit: item.servingSizeUnit,
        caloriesPerServing: item.caloriesPerServing,
        servingsUsed: 1,
      }],
    });
    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    await expect(page.getByLabel('Calories')).toBeVisible();
    return meal;
  }

  // The row turned into a linked row: read-only, with no save button.
  async function expectLinked(page) {
    await expect(page.getByText('Values come from this item. Edit it on the Items page.')).toBeVisible();
    await expect(page.getByLabel('Calories')).toHaveCount(0);
    await expect(saveButton(page)).toHaveCount(0);
  }

  async function pantryItems(api, account) {
    return (await (await api.get('/api/ingredients', auth(account.token))).json()).ingredients;
  }

  // The meal form is dirty after a save to the pantry, so the pantry opens in its own tab.
  async function openPantry(page) {
    const pantry = await page.context().newPage();
    await openItems(pantry);
    return pantry;
  }

  const dialog = (page) => page.getByRole('alertdialog', { name: 'Update item' });
  const saveButton = (page) => page.getByRole('button', { name: 'Save to items' });

  test('updates the pantry item a row was added from and keeps its brand', async ({
    signedInPage: page, api, account,
  }) => {
    const seeded = await seedPantryItem(api, account.token);
    await openUnlinkedRow(page, api, account, seeded);
    await fillAndSettle(page.getByLabel('Calories'), '200');
    const writes = recordPantryWrites(page);

    await saveButton(page).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toContainText('"E2E Peanut Butter"');
    await expect(dialog(page)).toContainText('Update "E2E Peanut Butter" in your items with this row\'s values?');

    const put = page.waitForResponse(
      (r) => r.url().includes('/api/ingredient?id=') && r.request().method() === 'PUT'
    );
    await dialog(page).getByRole('button', { name: 'Update' }).click();
    const response = await put;
    expect(response.status()).toBe(200);
    expect(response.url()).toContain(`id=${encodeURIComponent(seeded.id)}`);
    await expect(page.getByText('Updated E2E Peanut Butter in your items.')).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    expect(writes.filter((w) => w.startsWith('POST'))).toEqual([]);
    await expectLinked(page);

    const items = await pantryItems(api, account);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: seeded.id, caloriesPerServing: 200, brand: 'Testbrand' });

    const pantry = await openPantry(page);
    await expect(pantry.getByRole('heading', { name: 'E2E Peanut Butter', exact: true })).toHaveCount(1);
    await expect(pantry.locator('.meal-card')).toContainText('200 cal');
    await expect(pantry.locator('.meal-card')).toContainText('Testbrand');
  });

  test('changes nothing when the update is cancelled', async ({ signedInPage: page, api, account }) => {
    const seeded = await seedPantryItem(api, account.token);
    await openUnlinkedRow(page, api, account, seeded);
    await fillAndSettle(page.getByLabel('Calories'), '200');
    const writes = recordPantryWrites(page);

    await saveButton(page).click();
    await expect(dialog(page)).toBeVisible();
    // Not disabled while the dialog waits for an answer.
    await expect(saveButton(page)).toBeEnabled();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(page)).toHaveCount(0);
    // Still unlinked and editable.
    await expect(page.getByLabel('Calories')).toHaveValue('200');

    expect(writes).toEqual([]);
    const items = await pantryItems(api, account);
    expect(items).toHaveLength(1);
    expect(items[0].caloriesPerServing).toBe(190);
  });

  test('creates a typed-in row once and links the row to the new item', async ({
    signedInPage: page, api, account,
  }) => {
    await page.goto('/meal/new');
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();
    await fillAndSettle(page.getByLabel('Ingredient 1 name'), 'Fresh Oats');
    await fillAndSettle(page.getByLabel('Calories'), '150');
    const writes = recordPantryWrites(page);

    const post = page.waitForResponse(
      (r) => r.url().includes('/api/ingredients') && r.request().method() === 'POST'
    );
    await saveButton(page).click();
    const created = await post;
    expect(created.status()).toBe(201);
    const createdId = (await created.json()).ingredient.id;
    await expect(page.getByText('Saved Fresh Oats to your items.')).toBeVisible();
    // Linked now, so a second click cannot add a copy.
    await expectLinked(page);
    await expect(page.locator('.ingredient-name-text')).toHaveText('Fresh Oats');

    expect(writes).toHaveLength(1);
    expect(createdId).toMatch(/^[0-9a-f]{24}$/);
    const items = await pantryItems(api, account);
    expect(items.filter((i) => i.name === 'Fresh Oats')).toHaveLength(1);

    const pantry = await openPantry(page);
    await expect(pantry.getByRole('heading', { name: 'Fresh Oats', exact: true })).toHaveCount(1);
  });

  test('offers the pantry item with the row\'s barcode', async ({ signedInPage: page, api, account }) => {
    const seeded = await seedPantryItem(api, account.token);
    const meal = await seedMeal(api, account.token, {
      ingredients: [{
        // The 14-digit form a lookup saves; the seeded item holds the 13-digit form.
        id: 'seed-1', name: 'Peanut Butter Row', barcode: '09999999999994', caloriesPerServing: 180, servingsUsed: 1,
      }],
    });
    const writes = recordPantryWrites(page);

    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    await saveButton(page).click();
    await expect(dialog(page)).toContainText('"E2E Peanut Butter"');

    const put = page.waitForResponse(
      (r) => r.url().includes('/api/ingredient?id=') && r.request().method() === 'PUT'
    );
    await dialog(page).getByRole('button', { name: 'Update' }).click();
    const response = await put;
    expect(response.status()).toBe(200);
    expect(response.url()).toContain(`id=${encodeURIComponent(seeded.id)}`);
    expect(writes.filter((w) => w.startsWith('POST'))).toEqual([]);
    expect(await pantryItems(api, account)).toHaveLength(1);
  });

  test('offers the pantry item with the row\'s name when it has no barcode', async ({ signedInPage: page, api, account }) => {
    const seeded = await seedPantryItem(api, account.token, { name: 'Rolled Oats', barcode: '' });
    const meal = await seedMeal(api, account.token, {
      ingredients: [{ id: 'seed-1', name: 'rolled oats', caloriesPerServing: 150, servingsUsed: 1 }],
    });
    const writes = recordPantryWrites(page);

    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    await saveButton(page).click();
    await expect(dialog(page)).toContainText('"Rolled Oats"');

    const put = page.waitForResponse(
      (r) => r.url().includes('/api/ingredient?id=') && r.request().method() === 'PUT'
    );
    await dialog(page).getByRole('button', { name: 'Update' }).click();
    expect((await put).url()).toContain(`id=${encodeURIComponent(seeded.id)}`);
    expect(writes.filter((w) => w.startsWith('POST'))).toEqual([]);
    expect(await pantryItems(api, account)).toHaveLength(1);
  });

  test('creates the item again when the row\'s source was deleted, and links the new one', async ({
    signedInPage: page, api, account,
  }) => {
    const gone = await seedPantryItem(api, account.token, { name: 'Gone Item', barcode: '1111111111111' });
    const deleted = await api.delete(`/api/ingredient?id=${encodeURIComponent(gone.id)}`, auth(account.token));
    expect(deleted.ok()).toBe(true);
    await seedPantryItem(api, account.token);
    const meal = await seedMeal(api, account.token, {
      ingredients: [{
        id: 'seed-1', name: 'Gone Item', sourceIngredientId: gone.id, barcode: '2222222222222',
        caloriesPerServing: 100, servingsUsed: 1,
      }],
    });

    await page.goto(`/meal/${meal.id}/edit`);
    await page.getByRole('button', { name: 'Expand ingredient 1' }).click();
    const post = page.waitForResponse(
      (r) => r.url().includes('/api/ingredients') && r.request().method() === 'POST'
    );
    await saveButton(page).click();
    const created = await post;
    expect(created.status()).toBe(201);
    const createdId = (await created.json()).ingredient.id;
    expect(createdId).not.toBe(gone.id);
    await expect(page.getByText('Saved Gone Item to your items.')).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    await expectLinked(page);

    // Saving the meal stores the link to the new item.
    const put = page.waitForResponse(
      (r) => r.url().includes('/api/meal?id=') && r.request().method() === 'PUT'
    );
    await page.getByRole('button', { name: 'Save Meal' }).click();
    expect((await put).status()).toBe(200);
    const { meal: saved } = await (await api.get(`/api/meal?id=${meal.id}`, auth(account.token))).json();
    expect(saved.ingredients[0]).toMatchObject({ itemId: createdId, sourceIngredientId: createdId });
  });

  test('asks for a name and sends no write when the row has none', async ({ signedInPage: page }) => {
    await page.goto('/meal/new');
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();
    const writes = recordPantryWrites(page);

    await saveButton(page).click();
    await expect(page.getByText('Give the ingredient a name before saving it to your items.')).toBeVisible();
    await expect(saveButton(page)).toBeEnabled();
    expect(writes).toEqual([]);
  });

  test('sends no save when the pantry lookup fails', async ({ signedInPage: page, api, account }) => {
    const seeded = await seedPantryItem(api, account.token);
    await openUnlinkedRow(page, api, account, seeded);
    await page.route('**/api/ingredients', (route) => (
      route.request().method() === 'GET'
        ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Pantry is down' }) })
        : route.continue()
    ));
    const writes = recordPantryWrites(page);

    await saveButton(page).click();
    await expect(page.getByText('Pantry is down')).toBeVisible();
    await expect(saveButton(page)).toBeEnabled();
    await expect(dialog(page)).toHaveCount(0);
    expect(writes).toEqual([]);
  });

  test('fits the update dialog on a phone', async ({ signedInPage: page, api, account }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const seeded = await seedPantryItem(api, account.token);
    await openUnlinkedRow(page, api, account, seeded);
    await saveButton(page).click();
    await expect(dialog(page)).toBeVisible();

    for (const name of ['Update', 'Cancel']) {
      const box = await dialog(page).getByRole('button', { name }).boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(box.y + box.height).toBeLessThanOrEqual(844);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
