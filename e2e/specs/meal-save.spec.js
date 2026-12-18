import { test, expect, seedPantryItem, fillAndSettle } from '../fixtures.js';

/**
 * The save path.
 *
 * A regression here shipped once already. Entering an amount in grams
 * derives a fractional serving count, and a step="0.1" constraint on the
 * servings field made the browser reject it. Native validation blocks
 * submit before any handler runs, so the Save button did nothing at all:
 * no error, no request, no clue. Unit tests could not see it, because
 * none of them submit a form.
 */
test.describe('saving a meal', () => {
  test('saves when the amount in grams gives a fractional serving count', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token);

    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Grams Entry Meal');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');

    await page.getByRole('button', { name: 'Add from pantry' }).click();
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: /Add 1 to meal/ }).click();

    // 50 g of a 32 g serving is 1.5625 servings. That is the value that
    // used to be rejected.
    await fillAndSettle(page.getByLabel('Amount used (g)'), '50');
    await expect(page.getByLabel('Servings used')).toHaveValue('1.5625');

    const saveRequest = page.waitForResponse(
      (r) => r.url().includes('/api/meals') && r.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Save Meal' }).click();

    expect((await saveRequest).status(), 'the POST must actually happen').toBe(201);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: 'Grams Entry Meal' })).toBeVisible();
  });

  test('every numeric field accepts a computed value', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token);
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Validity Meal');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '3');
    await page.getByRole('button', { name: 'Add from pantry' }).click();
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: /Add 1 to meal/ }).click();
    await fillAndSettle(page.getByLabel('Amount used (g)'), '47');

    // Ask the browser directly, rather than inferring from behaviour.
    const invalid = await page.evaluate(() =>
      [...document.querySelector('form.meal-form').elements]
        .filter((el) => el.willValidate && !el.checkValidity())
        .map((el) => ({ id: el.id, value: el.value, message: el.validationMessage }))
    );
    expect(invalid, 'no field may be invalid after normal entry').toEqual([]);
  });

  test('scaling keeps per-serving macros and still saves', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token);
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Scaled Meal');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');
    await page.getByRole('button', { name: 'Add from pantry' }).click();
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: /Add 1 to meal/ }).click();
    // 50 g of a 32 g serving is 1.5625 servings, deliberately not a round
    // number, so the scaled result is not a multiple of 0.1 either.
    await fillAndSettle(page.getByLabel('Amount used (g)'), '50');

    // Scoped by the heading, because the Cost section also contains the
    // words "Per Serving".
    const perServingSection = page.locator('.totals-section').filter({
      has: page.getByRole('heading', { level: 4, name: /^Per Serving/ }),
    });
    const perServingBefore = await perServingSection.locator('.macro-item').allInnerTexts();

    await fillAndSettle(page.getByLabel('Scale recipe to'), '3');
    await page.getByRole('button', { name: 'Scale', exact: true }).click();

    // Wait for the toast, which only appears once the scale has been
    // applied to state. Asserting on the fields before that races the
    // re-render.
    await expect(page.getByText(/Scaled from 2 to 3 servings/)).toBeVisible();

    await expect(page.getByLabel('Servings Per Meal')).toHaveValue('3');
    await expect(page.getByLabel('Amount used (g)')).toHaveValue('75');
    // 1.5625 scaled by 3/2. Deliberately not a multiple of 0.1, so a
    // step="0.1" regression makes this fail.
    await expect(page.getByLabel('Servings used')).toHaveValue('2.3438');

    const perServingAfter = await perServingSection.locator('.macro-item').allInnerTexts();
    expect(
      perServingAfter,
      'scaling must not change macros per serving'
    ).toEqual(perServingBefore);

    const saveRequest = page.waitForResponse(
      (r) => r.url().includes('/api/meals') && r.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Save Meal' }).click();
    expect((await saveRequest).status()).toBe(201);
  });

  test('a blocked submit reports why instead of doing nothing', async ({
    signedInPage: page,
  }) => {
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Bad Servings');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');

    // Drive the field out of range the way a stale value could.
    await page.evaluate(() => {
      const field = document.querySelector('#servings-per-meal');
      field.setAttribute('min', '5');
    });
    await page.getByRole('button', { name: 'Save Meal' }).click();

    // The onInvalidCapture backstop must surface something visible.
    await expect(page.locator('.toast-error')).toBeVisible();
  });

  test('editing an existing meal saves the changes', async ({
    signedInPage: page, api, account,
  }) => {
    const { seedMeal } = await import('../fixtures.js');
    const meal = await seedMeal(api, account.token, { name: 'Before Edit' });

    await page.goto(`/meal/${meal.id}/edit`);
    await expect(page.getByLabel('Meal Name')).toHaveValue('Before Edit');
    await fillAndSettle(page.getByLabel('Meal Name'), 'After Edit');

    const put = page.waitForResponse(
      (r) => r.url().includes('/api/meal?') && r.request().method() === 'PUT'
    );
    await page.getByRole('button', { name: 'Save Meal' }).click();
    expect((await put).status()).toBe(200);

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: 'After Edit' })).toBeVisible();
  });

  test('refuses to save an unsafe product URL on a new meal, then saves an https one', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token);

    const posts = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/meals') && r.method() === 'POST') posts.push(r);
    });

    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Unsafe Url Meal');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');
    await page.getByRole('button', { name: 'Add from pantry' }).click();
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: /Add 1 to meal/ }).click();

    // The new row opens by itself.
    const row = page.locator('.ingredient-row');
    await fillAndSettle(page.getByLabel('Product URL'), 'javascript:alert(1)');
    await expect(row.locator('.field-hint-error')).toHaveText(
      'Use a full http:// or https:// address.'
    );

    await page.getByRole('button', { name: 'Save Meal' }).click();
    await expect(page.locator('.toast-error')).toContainText('invalid product URL');
    await expect(page).toHaveURL(/\/meal\/new$/);
    expect(posts, 'an unsafe product URL must not be posted').toHaveLength(0);

    const fixedUrl = 'https://www.heb.com/e2e-fixed';
    await fillAndSettle(page.getByLabel('Product URL'), fixedUrl);
    await expect(row.locator('.field-hint-error')).toHaveCount(0);

    const saveRequest = page.waitForResponse(
      (r) => r.url().includes('/api/meals') && r.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Save Meal' }).click();
    const response = await saveRequest;

    expect(response.status(), 'the https URL must save').toBe(201);
    expect(response.request().postDataJSON().ingredients[0].productUrl).toBe(fixedUrl);
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('refuses to save an unsafe product URL when editing a meal', async ({
    signedInPage: page, api, account,
  }) => {
    const { seedMeal } = await import('../fixtures.js');
    const meal = await seedMeal(api, account.token, { name: 'Edit Unsafe Url' });

    const puts = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/meal?') && r.method() === 'PUT') puts.push(r);
    });

    await page.goto(`/meal/${meal.id}/edit`);
    await expect(page.getByLabel('Meal Name')).toHaveValue('Edit Unsafe Url');

    // Rows on the edit page start collapsed.
    await page.locator('.expand-button[aria-expanded="false"]').first().click();
    await fillAndSettle(page.getByLabel('Product URL'), 'javascript:alert(1)');
    await expect(page.locator('.ingredient-row .field-hint-error')).toHaveText(
      'Use a full http:// or https:// address.'
    );

    await page.getByRole('button', { name: 'Save Meal' }).click();
    await expect(page.locator('.toast-error')).toContainText('invalid product URL');
    await expect(page).toHaveURL(new RegExp(`/meal/${meal.id}/edit$`));
    expect(puts, 'an unsafe product URL must not be sent').toHaveLength(0);
  });

  test('Enter in the pantry picker search does not save a new meal', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token);

    const posts = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/meals') && r.method() === 'POST') posts.push(r);
    });

    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Picker Enter test');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');
    await page.getByRole('button', { name: 'Add from pantry' }).click();

    const dialog = page.getByRole('dialog', { name: 'Add from pantry' });
    const search = page.locator('#pantry-search');
    await expect(dialog).toBeVisible();

    // With text, then with the box empty.
    await search.fill('peanut');
    await search.press('Enter');
    await search.fill('');
    await search.press('Enter');
    await search.fill('peanut');
    await search.press('Enter');

    // Enter on a checkbox must not submit either.
    const checkbox = page.getByRole('checkbox').first();
    await checkbox.focus();
    await checkbox.press('Enter');

    await expect(page).toHaveURL(/\/meal\/new$/);
    await expect(dialog).toBeVisible();
    await expect(search).toHaveValue('peanut');
    expect(posts, 'Enter in the picker must not post the meal').toHaveLength(0);

    const list = await api.get('/api/meals', {
      headers: { authorization: `Bearer ${account.token}` },
    });
    expect((await list.json()).meals).toEqual([]);

    // The picker still works and the meal still saves.
    await checkbox.check();
    await page.getByRole('button', { name: /Add 1 to meal/ }).click();
    await expect(page.getByRole('heading', { name: 'Ingredients (1)' })).toBeVisible();

    const saveRequest = page.waitForResponse(
      (r) => r.url().includes('/api/meals') && r.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Save Meal' }).click();
    expect((await saveRequest).status()).toBe(201);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: 'Picker Enter test' })).toBeVisible();
  });

  test('Enter in the pantry picker search does not save an edited meal', async ({
    signedInPage: page, api, account,
  }) => {
    const { seedMeal } = await import('../fixtures.js');
    await seedPantryItem(api, account.token);
    const meal = await seedMeal(api, account.token, { name: 'Picker Enter Edit' });

    const puts = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/meal?') && r.method() === 'PUT') puts.push(r);
    });

    await page.goto(`/meal/${meal.id}/edit`);
    await expect(page.getByLabel('Meal Name')).toHaveValue('Picker Enter Edit');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Changed But Unsaved');
    await page.getByRole('button', { name: 'Add from pantry' }).click();

    const search = page.locator('#pantry-search');
    await search.fill('peanut');
    await search.press('Enter');

    await expect(page).toHaveURL(new RegExp(`/meal/${meal.id}/edit$`));
    await expect(page.getByRole('dialog', { name: 'Add from pantry' })).toBeVisible();
    await expect(search).toHaveValue('peanut');
    expect(puts, 'Enter in the picker must not save the edit').toHaveLength(0);

    const stored = await api.get('/api/meals', {
      headers: { authorization: `Bearer ${account.token}` },
    });
    const { meals } = await stored.json();
    expect(meals.map((m) => m.name)).toEqual(['Picker Enter Edit']);
  });
});
