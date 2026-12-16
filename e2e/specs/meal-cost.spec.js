import {
  test, expect, seedMeal, seedPantryItem, fillAndSettle,
} from '../fixtures.js';

/** One $10 ingredient; a field set to undefined is left off the record. */
function ingredient(overrides) {
  return {
    id: 'cost-1', name: 'Ten Dollar Thing', servingSizeQuantity: 100, servingSizeUnit: 'g',
    servingsPerContainer: 20, caloriesPerServing: 100, proteinPerServing: 10,
    carbsPerServing: 10, fatPerServing: 1, price: 10, servingsUsed: 0,
    productUrl: '', ...overrides,
  };
}

/** Seed a one-serving meal holding that ingredient. */
function seedCostMeal(api, token, overrides = {}) {
  return seedMeal(api, token, {
    name: 'Cost Check', servingsPerMeal: 1, ingredients: [ingredient(overrides)],
  });
}

test.describe('meal cost', () => {
  test('no servings used costs nothing on the meal view, dashboard and shopping list', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedCostMeal(api, account.token);

    await page.goto(`/meal/${meal.id}`);
    const totals = page.locator('.macro-totals');
    await expect(totals).toContainText('Store Cost (All Ingredients)');
    await expect(totals).toContainText('$10.00');
    await expect(totals).not.toContainText('Actual Cost');

    await page.goto('/dashboard');
    const card = page.locator('.meal-card', { hasText: 'Cost Check' });
    await expect(card).toContainText('1 ingredient');
    await expect(card).not.toContainText('$');

    await page.goto('/shopping-list');
    await page.getByRole('checkbox').first().check();
    const row = page.locator('.shopping-item', { hasText: 'Ten Dollar Thing' });
    await expect(row).toBeVisible();
    await expect(row).not.toContainText('$');
    // The estimated total is hidden when it is zero.
    await expect(page.getByRole('heading', { name: 'Estimated total' })).toHaveCount(0);
  });

  test('an ingredient with no servings per container keeps its full price', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedCostMeal(api, account.token, {
      servingsPerContainer: undefined, servingsUsed: 1,
    });

    await page.goto(`/meal/${meal.id}`);
    await expect(page.locator('.macro-totals .macro-item', { hasText: 'Actual Cost' }))
      .toContainText('$10.00');

    await page.goto('/dashboard');
    await expect(page.locator('.meal-card', { hasText: 'Cost Check' }))
      .toContainText('$10.00 per serving');
  });

  test('the dashboard still prorates a partly used container', async ({
    signedInPage: page, api, account,
  }) => {
    await seedCostMeal(api, account.token, { servingsPerContainer: 4, servingsUsed: 1 });

    await page.goto('/dashboard');
    await expect(page.locator('.meal-card', { hasText: 'Cost Check' }))
      .toContainText('$2.50 per serving');
  });

  test('an item just added from the pantry costs nothing until servings are entered', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token, { price: 10, servingsPerContainer: 20 });
    await page.goto('/meal/new');
    await page.getByRole('button', { name: 'Add from pantry' }).click();
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: /Add 1 to meal/ }).click();

    const totals = page.locator('.macro-totals');
    await expect(totals).toContainText('Store Cost (All Ingredients)');
    await expect(totals).not.toContainText('Actual Cost');

    await fillAndSettle(page.getByLabel('Servings used'), '5');
    await expect(totals.locator('.macro-item', { hasText: 'Actual Cost' })).toContainText('$2.50');
  });
});
