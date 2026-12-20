import { test, expect, seedMeal, seedPantryItem } from '../fixtures.js';

/**
 * Accessibility regressions.
 *
 * These all describe defects the app actually had: inputs with no
 * associated label, and sortable column headers that were click handlers on
 * bare th elements, so sorting was mouse-only.
 */
test.describe('accessibility', () => {
  test('every visible form control has an accessible name', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token);

    for (const route of ['/items', '/settings', '/meal/new']) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');

      const unnamed = await page.evaluate(() => {
        const controls = [...document.querySelectorAll('input, select, textarea')];
        return controls
          .filter((el) => el.type !== 'hidden' && el.offsetParent !== null)
          .filter((el) => {
            const byFor = el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
            const byWrap = el.closest('label');
            const byAria = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby');
            return !byFor && !byWrap && !byAria;
          })
          .map((el) => ({ tag: el.tagName, type: el.type, id: el.id, name: el.name }));
      });

      expect(unnamed, `unnamed controls on ${route}`).toEqual([]);
    }
  });

  test('ingredient row fields are labelled once expanded', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token);
    await page.goto('/meal/new');
    await page.getByRole('button', { name: 'Add items' }).click();
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: /Add 1 to meal/ }).click();

    // The row auto-expands. A row linked to an item shows its values as
    // text, so only the amount fields and notes are inputs.
    const linked = page.locator('.ingredient-row').first();
    for (const label of ['Amount used (g)', 'Servings used', 'Notes']) {
      await expect(linked.getByLabel(label, { exact: true })).toBeVisible();
    }

    // A typed-in row has every field.
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();
    const typed = page.locator('.ingredient-row').nth(1);
    for (const label of ['Ingredient 2 name', 'Serving size', 'Calories', 'Protein (g)', 'Servings used', 'Notes']) {
      await expect(typed.getByLabel(label, { exact: true })).toBeVisible();
    }
  });

  test('each ingredient row has its own Barcode label and input', async ({
    signedInPage: page,
  }) => {
    await page.goto('/meal/new');
    const add = page.getByRole('button', { name: '+ Add Ingredient' });
    await add.click();
    await add.click();

    const rows = page.locator('.ingredient-row');
    await expect(rows).toHaveCount(2);
    for (const row of [rows.nth(0), rows.nth(1)]) {
      const toggle = row.locator('.expand-button');
      if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    }

    const labelled = page.getByLabel('Barcode');
    await expect(labelled).toHaveCount(2);
    await expect(labelled.nth(0)).toBeVisible();
    await expect(labelled.nth(1)).toBeVisible();
    const first = rows.nth(0).locator('.barcode-lookup input[type="text"]');
    const second = rows.nth(1).locator('.barcode-lookup input[type="text"]');
    expect(await first.getAttribute('id')).not.toBe(await second.getAttribute('id'));

    const duplicated = await page.evaluate(() => {
      const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
      return ids.filter((id, i) => ids.indexOf(id) !== i);
    });
    expect(duplicated, 'duplicated ids on /meal/new').toEqual([]);

    await rows.nth(1).getByText('Barcode', { exact: true }).click();
    await expect(second).toBeFocused();

    await labelled.nth(1).fill('12345678');
    await expect(second).toHaveValue('12345678');
    await expect(first).toHaveValue('');
  });

  test('the three section titles in an expanded row are h4 headings and every label has a control', async ({
    signedInPage: page,
  }) => {
    await page.goto('/meal/new');
    await page.getByRole('button', { name: '+ Add Ingredient' }).click();
    const row = page.locator('.ingredient-row');
    const toggle = row.locator('.expand-button');
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    await expect(row.locator('h4')).toHaveText([
      'Fill in the nutrition facts',
      'Nutrition facts, per serving',
      'How much this recipe uses',
    ]);
    await expect(row.getByRole('heading', { level: 4 })).toHaveCount(3);

    // A label with no control is what these titles used to be.
    const orphans = await page.evaluate(() => [
      ...document.querySelectorAll('.ingredient-row label'),
    ].filter((l) => !l.control).map((l) => l.textContent));
    expect(orphans, 'labels without a control').toEqual([]);

    // The titles keep their look.
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const styles = await row.locator('.form-group-label h4').evaluateAll((els) => els.map((el) => {
        const c = getComputedStyle(el);
        return [c.fontSize, c.fontWeight, c.color, c.marginTop, c.marginBottom];
      }));
      expect(styles, `h4 styles at ${width}px`).toEqual(
        Array(3).fill(['15.2px', '600', 'rgb(51, 51, 51)', '0px', '0px']),
      );
    }
  });

  test('the expand toggle reports its state', async ({ signedInPage: page, api, account }) => {
    await seedPantryItem(api, account.token);
    await page.goto('/meal/new');
    await page.getByRole('button', { name: 'Add items' }).click();
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: /Add 1 to meal/ }).click();

    const toggle = page.locator('.expand-button').first();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  test('ingredient table sorts from the keyboard and reports aria-sort', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token, { name: 'Sortable' });
    await page.goto(`/meal/${meal.id}`);

    const headers = page.locator('.ingredients-table thead th');
    await expect(headers.first()).toHaveAttribute('aria-sort', 'ascending');

    const proteinHeader = page.locator('.ingredients-table thead th', { hasText: 'Protein' });
    await expect(proteinHeader).toHaveAttribute('aria-sort', 'none');

    // Reached and activated with the keyboard alone.
    const button = proteinHeader.getByRole('button');
    await button.focus();
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(proteinHeader).toHaveAttribute('aria-sort', 'ascending');
    await expect(headers.first()).toHaveAttribute('aria-sort', 'none');

    // A second press reverses it.
    await page.keyboard.press('Enter');
    await expect(proteinHeader).toHaveAttribute('aria-sort', 'descending');
  });

  test('the confirm dialog traps focus and closes on Escape', async ({
    signedInPage: page, api, account,
  }) => {
    await seedMeal(api, account.token, { name: 'Focus Test' });
    await page.goto('/dashboard');

    const trigger = page.getByRole('button', { name: 'Delete' });
    await trigger.click();

    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    // Focus moves into the dialog rather than staying behind it.
    await expect(dialog.getByRole('button', { name: 'Delete' })).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    // Focus returns to whatever opened it.
    await expect(trigger).toBeFocused();
  });

  test('the pantry picker traps focus, closes on Escape and returns focus', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token);
    await page.goto('/meal/new');
    const mealName = page.locator('#meal-name');
    await mealName.fill('Picker Focus Test');

    const trigger = page.getByRole('button', { name: 'Add items' });
    await trigger.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    // Wait for the pantry to load so the checkbox is part of the Tab cycle.
    await expect(dialog.getByRole('checkbox')).toBeVisible();
    const search = dialog.getByLabel('Search', { exact: true });
    await expect(search).toBeFocused();

    // Tab past the last control: focus stays inside the dialog and never
    // sits on the disabled Add button.
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Tab');
      const where = await page.evaluate(() => ({
        inDialog: !!document.activeElement?.closest('[role="dialog"]'),
        disabled: !!document.activeElement?.disabled,
      }));
      expect(where).toEqual({ inDialog: true, disabled: false });
    }

    // Shift+Tab from the first control wraps to the last one.
    await search.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    // Escape closed only the picker: the meal form is untouched and unsaved.
    await expect(page).toHaveURL(/\/meal\/new$/);
    await expect(mealName).toHaveValue('Picker Focus Test');
  });

  test('each page has exactly one h1 and a document title', async ({ signedInPage: page }) => {
    for (const route of ['/dashboard', '/items', '/shopping-list', '/settings']) {
      await page.goto(route);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page).toHaveTitle(/Meal Prep Pantry/);
    }
  });
});
