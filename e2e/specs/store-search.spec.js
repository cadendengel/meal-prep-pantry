import { test, expect, seedMeal, seedPantryItem } from '../fixtures.js';

const EGGS = {
  name: 'Large Eggs',
  brand: 'Kroger',
  barcode: '0001111060903',
  productUrl: '',
};

function card(page, name) {
  return page.locator('.meal-card', { has: page.getByRole('heading', { name, exact: true }) });
}

async function expectNoSideScroll(page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBe(clientWidth);
}

async function expectInViewport(page, locator) {
  const box = await locator.boundingBox();
  const { width } = page.viewportSize();
  expect(box).not.toBeNull();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
}

test.describe('store search links', () => {
  test('a pantry item with brand, name and barcode links to each store chosen (AC-1, AC-2)', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token, EGGS);
    await page.goto('/items');

    const eggs = card(page, 'Large Eggs');
    const select = eggs.getByLabel('Store to search for Large Eggs');
    const byName = eggs.getByRole('link', { name: 'Search name' });
    const byBarcode = eggs.getByRole('link', { name: 'Search barcode' });

    await select.selectOption({ label: 'Walmart' });
    await expect(byName).toHaveAttribute('href', 'https://www.walmart.com/search?q=Kroger%20Large%20Eggs');
    await expect(byBarcode).toHaveAttribute('href', 'https://www.walmart.com/search?q=0001111060903');
    for (const link of [byName, byBarcode]) {
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }

    await select.selectOption({ label: 'Target' });
    await expect(byName).toHaveAttribute('href', 'https://www.target.com/s?searchTerm=Kroger%20Large%20Eggs');
    await expect(byBarcode).toHaveAttribute('href', 'https://www.target.com/s?searchTerm=0001111060903');
  });

  test('an item without a barcode shows only Search name (AC-2)', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token, { ...EGGS, name: 'Loose Apples', brand: '', barcode: '' });
    await page.goto('/items');

    const apples = card(page, 'Loose Apples');
    await apples.getByLabel('Store to search for Loose Apples').selectOption({ label: 'Costco' });
    await expect(apples.getByRole('link', { name: 'Search name' }))
      .toHaveAttribute('href', 'https://www.costco.com/s?keyword=Loose%20Apples');
    await expect(apples.getByRole('link', { name: 'Search barcode' })).toHaveCount(0);
  });

  test('an old item saved with only a name searches by its name, with no console error (AC-6)', async ({
    signedInPage: page, api, account,
  }) => {
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('pageerror', (err) => errors.push(err.message));
    const response = await api.post('/api/ingredients', {
      headers: { authorization: `Bearer ${account.token}` },
      data: { name: 'Bare Item' },
    });
    expect(response.status()).toBe(201);
    await page.goto('/items');

    const bare = card(page, 'Bare Item');
    await bare.getByLabel('Store to search for Bare Item').selectOption({ label: 'Amazon' });
    await expect(bare.getByRole('link', { name: 'Search name' }))
      .toHaveAttribute('href', 'https://www.amazon.com/s?k=Bare%20Item');
    await expect(bare.getByRole('link', { name: 'Search barcode' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('the store follows the Product URL, else the last pick, even after a reload (AC-4)', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token, { ...EGGS, name: 'HEB Rice', productUrl: 'https://www.heb.com/rice' });
    await seedPantryItem(api, account.token, { ...EGGS, name: 'No Link Beans', productUrl: '' });
    await page.goto('/items');

    const rice = page.getByLabel('Store to search for HEB Rice');
    const beans = page.getByLabel('Store to search for No Link Beans');
    await expect(rice.locator('option:checked')).toHaveText('H-E-B');
    // Nothing picked yet: the first store.
    await expect(beans.locator('option:checked')).toHaveText('Albertsons');

    await rice.selectOption({ label: 'Costco' });
    await page.reload();
    await expect(page.getByLabel('Store to search for No Link Beans').locator('option:checked')).toHaveText('Costco');
    // The Product URL still wins over the last pick.
    await expect(page.getByLabel('Store to search for HEB Rice').locator('option:checked')).toHaveText('H-E-B');

    // An unknown saved id is ignored.
    await page.evaluate(() => localStorage.setItem('storeSearch.lastStore', 'not-a-store'));
    await page.reload();
    await expect(page.getByLabel('Store to search for No Link Beans').locator('option:checked')).toHaveText('Albertsons');
  });

  test('shopping list rows show the store select and links (AC-5)', async ({
    signedInPage: page, api, account,
  }) => {
    await seedMeal(api, account.token, {
      name: 'Egg Breakfast',
      ingredients: [
        {
          id: 'eggs-1', name: 'Large Eggs', barcode: '0001111060903', productUrl: 'https://www.kroger.com/eggs',
          servingSizeQuantity: 50, servingSizeUnit: 'g', servingsPerContainer: 12,
          caloriesPerServing: 70, proteinPerServing: 6, carbsPerServing: 0, fatPerServing: 5,
          price: 4, servingsUsed: 2,
        },
        {
          id: 'toast-1', name: 'Toast & Jam', productUrl: '',
          servingSizeQuantity: 30, servingSizeUnit: 'g', servingsPerContainer: 20,
          caloriesPerServing: 80, proteinPerServing: 3, carbsPerServing: 15, fatPerServing: 1,
          price: 3, servingsUsed: 1,
        },
      ],
    });
    await page.goto('/shopping-list');
    await page.getByRole('checkbox').first().check();

    const eggs = page.locator('.shopping-item', { hasText: 'Large Eggs' });
    await expect(eggs.getByLabel('Store to search for Large Eggs').locator('option:checked')).toHaveText('Kroger');
    await expect(eggs.getByRole('link', { name: 'Search name' }))
      .toHaveAttribute('href', 'https://www.kroger.com/search?query=Large%20Eggs');
    await expect(eggs.getByRole('link', { name: 'Search barcode' }))
      .toHaveAttribute('href', 'https://www.kroger.com/search?query=0001111060903');

    const toast = page.locator('.shopping-item', { hasText: 'Toast & Jam' });
    await toast.getByLabel('Store to search for Toast & Jam').selectOption({ label: 'Publix' });
    const link = toast.getByRole('link', { name: 'Search name' });
    await expect(link).toHaveAttribute('href', 'https://www.publix.com/search?searchTerm=Toast%20%26%20Jam');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(toast.getByRole('link', { name: 'Search barcode' })).toHaveCount(0);
  });

  test('pantry and shopping list fit 390 px with Edit and Delete on screen (AC-7)', async ({
    signedInPage: page, api, account,
  }) => {
    const longName = 'Extra Large Free Range Organic Brown Eggs Family Pack';
    await seedPantryItem(api, account.token, {
      ...EGGS, name: longName, brand: 'Supercalifragilistic Farms Cooperative', productUrl: 'https://www.smithsfoodanddrug.com/eggs',
    });
    await seedMeal(api, account.token, {
      name: 'Narrow Meal',
      ingredients: [{
        id: 'n-1', name: longName, barcode: '0001111060903', productUrl: 'https://www.smithsfoodanddrug.com/eggs',
        servingSizeQuantity: 50, servingSizeUnit: 'g', servingsPerContainer: 12, caloriesPerServing: 70,
        proteinPerServing: 6, carbsPerServing: 0, fatPerServing: 5, price: 4, servingsUsed: 2,
      }],
    });
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto('/items');
    const eggs = card(page, longName);
    await expect(eggs.getByRole('link', { name: 'Search barcode' })).toBeVisible();
    await expectNoSideScroll(page);
    await expectInViewport(page, eggs.getByRole('button', { name: 'Edit' }));
    await expectInViewport(page, eggs.getByRole('button', { name: 'Delete' }));
    await expectInViewport(page, eggs.getByLabel(`Store to search for ${longName}`));

    await page.goto('/shopping-list');
    await page.getByRole('checkbox').first().check();
    await expect(page.locator('.shopping-item').getByRole('link', { name: 'Search barcode' })).toBeVisible();
    await expectNoSideScroll(page);
  });
});
