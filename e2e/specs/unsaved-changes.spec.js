import {
  test, expect, seedMeal, seedPantryItem, fillAndSettle,
} from '../fixtures.js';

/**
 * A link in the app header, by its exact label.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} name
 */
function navLink(page, name) {
  return page.getByRole('navigation').getByRole('link', { name, exact: true });
}

test.describe('unsaved changes', () => {
  test('warns before leaving a meal with edits', async ({ signedInPage: page }) => {
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Half Finished');

    await page.getByRole('button', { name: 'Cancel' }).click();

    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/have not saved/i);

    // Choosing to stay keeps both the page and the typed value.
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page).toHaveURL(/\/meal\/new$/);
    await expect(page.getByLabel('Meal Name')).toHaveValue('Half Finished');
  });

  test('leaves when the warning is accepted', async ({ signedInPage: page }) => {
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Abandoned');

    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Discard and leave' }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('does not warn when nothing was changed', async ({ signedInPage: page }) => {
    await page.goto('/meal/new');
    await page.getByRole('button', { name: 'Cancel' }).click();

    // Straight out, no dialog.
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  test('editing ingredient rows logs no React update-during-render warning', async ({ signedInPage: page }) => {
    const errors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/meal/new');
    const add = page.getByRole('button', { name: '+ Add Ingredient' });
    await add.click();
    await add.click();
    await fillAndSettle(page.getByLabel('Meal Name'), 'Warning Free');
    await page.getByRole('button', { name: /^Delete/ }).first().click();
    await expect(page.getByRole('button', { name: /^Delete/ })).toHaveCount(1);

    expect(errors.filter((text) => text.includes('Cannot update a component'))).toEqual([]);

    // The form is still marked dirty, so leaving asks first.
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('alertdialog', { name: 'Discard your changes?' })).toBeVisible();
  });

  test('does not warn after a successful save',async ({ signedInPage: page, api, account }) => {
    await seedPantryItem(api, account.token);
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Saved Then Left');
    await fillAndSettle(page.getByLabel('Servings Per Meal'), '2');

    await page.getByRole('button', { name: 'Save Meal' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    // Saving clears the dirty state, so no prompt appeared on the way out.
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  test('registers a beforeunload guard while dirty', async ({ signedInPage: page }) => {
    await page.goto('/meal/new');

    const before = await page.evaluate(() => {
      let registered = false;
      const original = window.addEventListener;
      window.addEventListener = function (type, ...rest) {
        if (type === 'beforeunload') registered = true;
        return original.call(this, type, ...rest);
      };
      window.__checkRegistered = () => registered;
      return true;
    });
    expect(before).toBe(true);

    await fillAndSettle(page.getByLabel('Meal Name'), 'Dirty Now');
    // The effect runs on the change, so the listener is added by now.
    await expect
      .poll(() => page.evaluate(() => window.__checkRegistered()))
      .toBe(true);
  });

  test('warns when editing an existing meal too', async ({ signedInPage: page, api, account }) => {
    const meal = await seedMeal(api, account.token, { name: 'Existing' });
    await page.goto(`/meal/${meal.id}/edit`);

    await fillAndSettle(page.getByLabel('Meal Name'), 'Existing Edited');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
  });

  test('a nav link on a dirty meal asks first, and Keep editing stays', async ({ signedInPage: page }) => {
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Half Finished');

    await navLink(page, 'Pantry').click();

    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Discard your changes?');
    await expect(page).toHaveURL(/\/meal\/new$/);

    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/meal\/new$/);
    await expect(page.getByLabel('Meal Name')).toHaveValue('Half Finished');
  });

  test('Escape keeps editing after a nav link was blocked', async ({ signedInPage: page }) => {
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Half Finished');

    await navLink(page, 'Settings').click();
    await expect(page.getByRole('alertdialog')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/meal\/new$/);
    await expect(page.getByLabel('Meal Name')).toHaveValue('Half Finished');
  });

  for (const [label, path] of [['Pantry', '/pantry'], ['Meals', '/dashboard']]) {
    test(`Discard and leave after '${label}' lands on ${path}`, async ({ signedInPage: page }) => {
      await page.goto('/meal/new');
      await fillAndSettle(page.getByLabel('Meal Name'), 'Abandoned');

      await navLink(page, label).click();
      await page.getByRole('button', { name: 'Discard and leave' }).click();

      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
    });
  }

  test('browser Back from a dirty meal asks first', async ({ signedInPage: page }) => {
    await page.goto('/dashboard');
    // Reach the editor through the app, so Back is an in-app navigation.
    await page.getByRole('button', { name: /New Meal/ }).click();
    await expect(page).toHaveURL(/\/meal\/new$/);
    await fillAndSettle(page.getByLabel('Meal Name'), 'Half Finished');

    await page.goBack();

    await expect(page.getByRole('alertdialog')).toBeVisible();
    await expect(page).toHaveURL(/\/meal\/new$/);
    await expect(page.getByLabel('Meal Name')).toHaveValue('Half Finished');

    await page.getByRole('button', { name: 'Discard and leave' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('a nav link on an existing meal with edits asks first', async ({ signedInPage: page, api, account }) => {
    const meal = await seedMeal(api, account.token, { name: 'Existing' });
    await page.goto(`/meal/${meal.id}/edit`);

    await fillAndSettle(page.getByLabel('Meal Name'), 'Existing Edited');
    await navLink(page, 'Shopping List').click();

    await expect(page.getByRole('alertdialog')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/meal/${meal.id}/edit$`));
  });

  test('nav links on a clean meal leave without asking', async ({ signedInPage: page }) => {
    await page.goto('/meal/new');
    await navLink(page, 'Pantry').click();

    await expect(page).toHaveURL(/\/pantry$/);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  test('discarding into another meal editor leaves that meal clean', async ({ signedInPage: page, api, account }) => {
    const mealA = await seedMeal(api, account.token, { name: 'Meal A' });
    const mealB = await seedMeal(api, account.token, { name: 'Meal B' });
    const editFor = (name) => page.locator('.meal-card', { hasText: name })
      .getByRole('button', { name: 'Edit', exact: true });

    // Reach both editors through the app, so history moves stay in-app.
    await page.goto('/dashboard');
    await editFor('Meal A').click();
    await expect(page).toHaveURL(new RegExp(`/meal/${mealA.id}/edit$`));
    await expect(page.getByLabel('Meal Name')).toHaveValue('Meal A');
    await navLink(page, 'Meals').click();
    await editFor('Meal B').click();
    await expect(page).toHaveURL(new RegExp(`/meal/${mealB.id}/edit$`));
    await expect(page.getByLabel('Meal Name')).toHaveValue('Meal B');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Meal B Edited');

    // Jump two entries back, to meal A's editor (the same MealEdit instance).
    await page.evaluate(() => window.history.go(-2));
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await page.getByRole('button', { name: 'Discard and leave' }).click();
    await expect(page).toHaveURL(new RegExp(`/meal/${mealA.id}/edit$`));
    await expect(page.getByLabel('Meal Name')).toHaveValue('Meal A');

    // Meal A was not touched, so leaving it does not ask.
    await navLink(page, 'Pantry').click();
    await expect(page).toHaveURL(/\/pantry$/);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  test('the narrow-screen menu is guarded too', async ({ signedInPage: page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Half Finished');

    await page.getByRole('button', { name: 'Open menu' }).click();
    await navLink(page, 'Settings').click();

    await expect(page.getByRole('alertdialog')).toBeVisible();
    await expect(page).toHaveURL(/\/meal\/new$/);
  });

  test('asks before Logout discards edits, and keeps them on request', async ({
    signedInPage: page, account,
  }) => {
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Half Finished');

    await page.getByRole('button', { name: 'Logout' }).click();

    const dialog = page.getByRole('alertdialog', { name: 'Discard your changes?' });
    await expect(dialog).toBeVisible();
    // Nothing is cleared until the question is answered.
    await expect(page).toHaveURL(/\/meal\/new$/);
    await expect(page.getByText(account.user.name)).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe(account.token);

    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/meal\/new$/);
    await expect(page.getByLabel('Meal Name')).toHaveValue('Half Finished');

    // Escape is the same answer as Keep editing.
    await page.getByRole('button', { name: 'Logout' }).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/meal\/new$/);
    await expect(page.getByLabel('Meal Name')).toHaveValue('Half Finished');
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe(account.token);
  });

  test('Keep editing also drops a Back pressed while the Logout warning was up', async ({
    signedInPage: page,
  }) => {
    await page.goto('/dashboard');
    await page.getByRole('button', { name: /New Meal/ }).click();
    await expect(page).toHaveURL(/\/meal\/new$/);
    await fillAndSettle(page.getByLabel('Meal Name'), 'Half Finished');

    await page.getByRole('button', { name: 'Logout' }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/meal\/new$/);

    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.getByLabel('Meal Name')).toHaveValue('Half Finished');
  });

  test('signs out when the warning after Logout is accepted', async ({ signedInPage: page }) => {
    await page.goto('/meal/new');
    await fillAndSettle(page.getByLabel('Meal Name'), 'Half Finished');

    await page.getByRole('button', { name: 'Logout' }).click();
    await page.getByRole('button', { name: 'Discard and leave' }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'Login' })).toBeVisible();
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/$/);
  });

  test('logs out at once when nothing was changed', async ({ signedInPage: page }) => {
    await page.goto('/meal/new');
    await page.getByRole('button', { name: 'Logout' }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'Login' })).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });
});
