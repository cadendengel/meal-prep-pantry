import { test, expect, seedMeal } from '../fixtures.js';

function ingredient(overrides) {
  return {
    id: `ing-${Math.random().toString(36).slice(2)}`,
    name: 'Thing', servingSizeQuantity: 100, servingSizeUnit: 'g',
    servingsPerContainer: 10, caloriesPerServing: 100, proteinPerServing: 10,
    carbsPerServing: 10, fatPerServing: 1, price: 5, servingsUsed: 1,
    productUrl: '', ...overrides,
  };
}

function riceAndMilk(milkOverrides = {}) {
  return [
    ingredient({ name: 'Rice', servingSizeQuantity: 100, servingSizeUnit: 'g', servingsUsed: 2 }),
    ingredient({ name: 'Milk', servingSizeQuantity: 1, servingSizeUnit: 'cup', servingsUsed: 1, ...milkOverrides }),
  ];
}

const auth = (token) => ({ headers: { authorization: `Bearer ${token}` } });
const CANNOT_CONVERT = 'This meal mixes units that cannot convert into each other, so each is shown separately.';

async function saveEdit(page, mealId) {
  await page.goto(`/meal/${mealId}/edit`);
  await expect(page.locator('.meal-size-calculation')).toBeVisible();
  const put = page.waitForResponse(
    (r) => r.url().includes('/api/meal?') && r.request().method() === 'PUT'
  );
  await page.getByRole('button', { name: 'Save Meal' }).click();
  expect((await put).status()).toBe(200);
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.describe('meal serving size with densities', () => {
  test('the form combines grams and cups when the cup has a density', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token, {
      name: 'Rice Pudding', servingsPerMeal: 2, ingredients: riceAndMilk({ density: 1 }),
    });

    await page.goto(`/meal/${meal.id}/edit`);
    const perServing = page.locator('.meal-size-calculation');
    await expect(perServing.locator('.serving-breakdown')).toHaveText('218.29 g');
    await expect(perServing).toContainText('converted using density');
    await expect(perServing).not.toContainText('cannot convert');
  });

  test('an old meal without a density shows each unit as before', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token, {
      name: 'Old Pudding', servingsPerMeal: 2, ingredients: riceAndMilk(),
    });

    await page.goto(`/meal/${meal.id}/edit`);
    const perServing = page.locator('.meal-size-calculation');
    await expect(perServing.locator('.serving-breakdown span')).toHaveText(['100 g', '0.5 cup']);
    await expect(perServing).toContainText(CANNOT_CONVERT);
    await expect(perServing).not.toContainText('converted using density');
  });

  test('saving the density meal marks its serving size on the view', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token, {
      name: 'Saved Pudding', servingsPerMeal: 2, ingredients: riceAndMilk({ density: 1 }),
    });

    await saveEdit(page, meal.id);

    const { meals } = await (await api.get('/api/meals', auth(account.token))).json();
    const saved = meals.find((m) => m.id === meal.id);
    expect(saved.servingSize).toBe(218.29);
    expect(saved.servingUnit).toBe('g');
    expect(saved.servingSizeUsesDensity).toBe(true);

    await page.goto(`/meal/${meal.id}`);
    await expect(page.locator('.info-item', { hasText: 'Serving Size:' }))
      .toHaveText('Serving Size: 218.29 g (converted using density)');
  });

  test('saving a meal without a density stores the flag as false', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token, {
      name: 'Plain Pudding', servingsPerMeal: 2, ingredients: riceAndMilk(),
    });

    await saveEdit(page, meal.id);

    const { meals } = await (await api.get('/api/meals', auth(account.token))).json();
    const saved = meals.find((m) => m.id === meal.id);
    expect(saved.servingSize).toBe(100);
    expect(saved.servingSizeUsesDensity).toBe(false);
  });

  test('a meal saved without the flag shows its serving size with no note', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token, {
      name: 'Older Meal', servingSize: 100, servingUnit: 'g', ingredients: riceAndMilk({ density: 1 }),
    });

    await page.goto(`/meal/${meal.id}`);
    await expect(page.locator('.info-item', { hasText: 'Serving Size:' }))
      .toHaveText('Serving Size: 100 g');
  });

  test('an all-cup meal with a density stays in cups', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token, {
      name: 'Just Milk', servingsPerMeal: 2,
      ingredients: [ingredient({ name: 'Milk', servingSizeQuantity: 1, servingSizeUnit: 'cup', density: 1 })],
    });

    await page.goto(`/meal/${meal.id}/edit`);
    const perServing = page.locator('.meal-size-calculation');
    await expect(perServing.locator('.serving-breakdown')).toHaveText('0.5 cup');
    await expect(perServing).not.toContainText('converted using density');
  });

  test('a duplicated density meal keeps its note', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token, {
      name: 'Dup Pudding', servingsPerMeal: 2, ingredients: riceAndMilk({ density: 1 }),
    });
    await saveEdit(page, meal.id);

    await page.getByRole('button', { name: 'Duplicate' }).click();
    await expect(page.getByText(/Created Dup Pudding \(copy\)/)).toBeVisible();

    const { meals } = await (await api.get('/api/meals', auth(account.token))).json();
    const copy = meals.find((m) => m.name === 'Dup Pudding (copy)');
    expect(copy.servingSizeUsesDensity).toBe(true);

    await page.goto(`/meal/${copy.id}`);
    await expect(page.locator('.info-item', { hasText: 'Serving Size:' }))
      .toHaveText('Serving Size: 218.29 g (converted using density)');
  });

  test.describe('mixed units that convert into each other', () => {
    const gramsAndOunce = () => [
      ingredient({ name: 'Rice', servingSizeQuantity: 100, servingSizeUnit: 'g', servingsUsed: 1 }),
      ingredient({ name: 'Cheese', servingSizeQuantity: 1, servingSizeUnit: 'oz', servingsUsed: 1 }),
    ];

    test('the form combines g and oz into one amount', async ({
      signedInPage: page, api, account,
    }) => {
      const meal = await seedMeal(api, account.token, {
        name: 'Mixed Mass', servingsPerMeal: 1, ingredients: gramsAndOunce(),
      });

      await page.goto(`/meal/${meal.id}/edit`);
      const perServing = page.locator('.meal-size-calculation');
      await expect(perServing.locator('.serving-breakdown')).toHaveText('128.35 g');
      await expect(perServing).not.toContainText('cannot convert');
      await expect(perServing).not.toContainText('converted using density');
    });

    test('saving stores the combined serving size and the view shows it', async ({
      signedInPage: page, api, account,
    }) => {
      const meal = await seedMeal(api, account.token, {
        name: 'Mixed Mass', servingsPerMeal: 1, ingredients: gramsAndOunce(),
      });

      await saveEdit(page, meal.id);

      const { meals } = await (await api.get('/api/meals', auth(account.token))).json();
      const saved = meals.find((m) => m.id === meal.id);
      expect(saved.servingSize).toBe(128.35);
      expect(saved.servingUnit).toBe('g');
      expect(saved.servingSizeUsesDensity).toBe(false);

      await page.goto(`/meal/${meal.id}`);
      await expect(page.locator('.info-item', { hasText: 'Serving Size:' }))
        .toHaveText('Serving Size: 128.35 g');
    });

    test('a meal saved with the old first-unit value still shows it', async ({
      signedInPage: page, api, account,
    }) => {
      const errors = [];
      page.on('pageerror', (error) => errors.push(error));
      const meal = await seedMeal(api, account.token, {
        name: 'Old Mixed Mass', servingsPerMeal: 1, servingSize: 100, servingUnit: 'g',
        ingredients: gramsAndOunce(),
      });

      await page.goto(`/meal/${meal.id}`);
      await expect(page.locator('.info-item', { hasText: 'Serving Size:' }))
        .toHaveText('Serving Size: 100 g');
      expect(errors).toEqual([]);
    });

    test('cups and tablespoons save in ml', async ({
      signedInPage: page, api, account,
    }) => {
      const meal = await seedMeal(api, account.token, {
        name: 'Mixed Volume', servingsPerMeal: 2,
        ingredients: [
          ingredient({ name: 'Milk', servingSizeQuantity: 1, servingSizeUnit: 'cup' }),
          ingredient({ name: 'Cream', servingSizeQuantity: 2, servingSizeUnit: 'tbsp' }),
        ],
      });

      await page.goto(`/meal/${meal.id}/edit`);
      await expect(page.locator('.meal-size-calculation .serving-breakdown')).toHaveText('133.08 ml');
      await saveEdit(page, meal.id);

      const { meals } = await (await api.get('/api/meals', auth(account.token))).json();
      const saved = meals.find((m) => m.id === meal.id);
      expect(saved.servingSize).toBe(133.08);
      expect(saved.servingUnit).toBe('ml');
    });
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('the marked serving size fits without scrolling sideways', async ({
      signedInPage: page, api, account,
    }) => {
      const meal = await seedMeal(api, account.token, {
        name: 'Phone Pudding', servingsPerMeal: 2, ingredients: riceAndMilk({ density: 1 }),
      });
      await saveEdit(page, meal.id);

      await page.goto(`/meal/${meal.id}`);
      await page.waitForLoadState('networkidle');
      const line = page.locator('.info-item', { hasText: 'Serving Size:' });
      await expect(line).toHaveText('Serving Size: 218.29 g (converted using density)');
      await expect(line).toBeInViewport({ ratio: 1 });

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBe(overflow.innerWidth);
    });
  });
});
