import { test, expect, seedMeal } from '../fixtures.js';

/**
 * Meals saved by older versions can hold an object where a string or a
 * number belongs. The API refuses such payloads now, so the bad fields are
 * injected by rewriting the GET responses, as a stored legacy record would
 * arrive.
 */

async function rewriteMeals(page, mutate) {
  await page.route('**/api/meals', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    mutate(body.meals || []);
    await route.fulfill({ response, json: body });
  });
}

async function rewriteMeal(page, mutate) {
  await page.route('**/api/meal?*', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    if (body.meal) mutate(body.meal);
    await route.fulfill({ response, json: body });
  });
}

async function crashDashboard(page) {
  await rewriteMeals(page, (meals) => {
    if (meals[0]) meals[0].name = { bad: true };
  });
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
}

test.describe('bad stored meal fields', () => {
  test('the dashboard shows a meal with object notes and servings without them', async ({
    signedInPage: page, api, account,
  }) => {
    await seedMeal(api, account.token, { name: 'Broken Fields', notes: '', servingsPerMeal: 2 });
    await seedMeal(api, account.token, { name: 'Good Fields', notes: 'weeknight', servingsPerMeal: 3 });

    await rewriteMeals(page, (meals) => {
      for (const meal of meals) {
        if (meal.name === 'Broken Fields') {
          meal.notes = { x: 1 };
          meal.servingsPerMeal = { y: 2 };
        }
      }
    });

    await page.goto('/dashboard');

    const broken = page.locator('.meal-card', { hasText: 'Broken Fields' });
    await expect(broken.getByRole('heading', { name: 'Broken Fields' })).toBeVisible();
    await expect(broken.locator('.meal-macros')).toContainText('cal');
    await expect(broken.locator('.meal-notes')).toHaveCount(0);
    await expect(broken.locator('.meal-meta')).not.toContainText('servings');
    await expect(broken).not.toContainText('[object Object]');

    // A valid meal keeps its notes and servings.
    const good = page.locator('.meal-card', { hasText: 'Good Fields' });
    await expect(good.locator('.meal-notes')).toHaveText('weeknight');
    await expect(good.locator('.meal-meta')).toContainText('3 servings');

    await expect(page.getByText('Something went wrong')).toHaveCount(0);
  });

  test('the meal page renders a meal with object notes', async ({
    signedInPage: page, api, account,
  }) => {
    const meal = await seedMeal(api, account.token, { name: 'Legacy Notes Meal' });

    await rewriteMeal(page, (m) => {
      m.notes = { x: 1 };
      if (m.ingredients?.[0]) m.ingredients[0].notes = { z: 3 };
    });

    await page.goto(`/meal/${meal.id}`);

    await expect(page.getByRole('heading', { level: 2, name: 'Legacy Notes Meal' })).toBeVisible();
    await expect(page.locator('.ingredients-table tbody tr')).toHaveCount(1);
    await expect(page.locator('.ingredients-table')).toContainText('E2E Peanut Butter');
    await expect(page.getByRole('button', { name: 'Edit Meal' })).toBeVisible();
    await expect(page.locator('.meal-notes')).toHaveCount(0);
    await expect(page.locator('.ingredient-notes')).toHaveCount(0);
    await expect(page.getByText('Objects are not valid as a React child')).toHaveCount(0);
    await expect(page.getByText('Something went wrong')).toHaveCount(0);
  });
});

test.describe('route error boundary', () => {
  test('a crash on the dashboard leaves the nav and Settings reachable', async ({
    signedInPage: page, api, account,
  }) => {
    await seedMeal(api, account.token, { name: 'Crash Meal' });
    await crashDashboard(page);

    // No automatic redirect away from the crash.
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator('.error-message')).not.toBeEmpty();

    const nav = page.locator('nav.navbar');
    for (const name of ['Meals', 'Pantry', 'Shopping List', 'Settings']) {
      await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
    }
    await expect(nav.getByRole('button', { name: 'Logout' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Go to Settings' })).toBeVisible();

    await nav.getByRole('link', { name: 'Settings', exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('heading', { name: 'Export your data' })).toBeVisible();
    await expect(page.getByText('Something went wrong')).toHaveCount(0);

    await crashDashboard(page);
    await nav.getByRole('link', { name: 'Pantry', exact: true }).click();
    await expect(page).toHaveURL(/\/pantry$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Pantry' })).toBeVisible();
    await expect(page.getByText('Something went wrong')).toHaveCount(0);

    await crashDashboard(page);
    await page.getByRole('button', { name: 'Go to Settings' }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('heading', { name: 'Export your data' })).toBeVisible();
  });

  test('the crash fallback fits a narrow screen', async ({ signedInPage: page, api, account }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedMeal(api, account.token, { name: 'Narrow Crash Meal' });
    await crashDashboard(page);

    await expect(page.locator('.nav-toggle')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Go to Settings' })).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    await page.locator('.nav-toggle').click();
    await page.getByRole('link', { name: 'Pantry', exact: true }).click();
    await expect(page).toHaveURL(/\/pantry$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Pantry' })).toBeVisible();
  });
});
