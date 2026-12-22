import { test, expect, seedPantryItem, fillAndSettle, openItems } from '../fixtures.js';

/**
 * The prices an item was saved with, by store and day, and what its card
 * shows of them. Dates come from the server's answer, so a run that crosses
 * midnight UTC still compares the right day.
 */

const cardOf = (page, name) => page.locator('.meal-card', {
  has: page.getByRole('heading', { name, exact: true }),
});

/** Submit the item form and return the item the server saved. */
async function save(page, method, button) {
  const response = page.waitForResponse((r) => /\/api\/ingredients?\b/.test(r.url())
    && r.request().method() === method);
  await page.getByRole('button', { name: button, exact: true }).click();
  return (await (await response).json()).ingredient;
}

/** Edit an item's Store and Price through its card. */
async function editPrice(page, name, store, price) {
  await cardOf(page, name).getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('#pantry-name')).toHaveValue(name);
  await fillAndSettle(page.locator('#pantry-store'), store);
  await fillAndSettle(page.locator('#pantry-price'), price);
  const item = await save(page, 'PUT', 'Save changes');
  // The form is empty again once the save has been applied.
  await expect(page.locator('#pantry-name')).toHaveValue('');
  return item;
}

test.describe('price history on an item card', () => {
  test('shows the last price per store and the cheapest paid (AC-1, AC-2)', async ({ signedInPage: page }) => {
    await openItems(page);
    await fillAndSettle(page.locator('#pantry-name'), 'Oats');
    await fillAndSettle(page.locator('#pantry-store'), 'Kroger');
    await fillAndSettle(page.locator('#pantry-price'), '3.49');
    await save(page, 'POST', 'Add item');

    const { priceHistory } = await editPrice(page, 'Oats', 'Walmart', '3.29');
    expect(priceHistory).toMatchObject([{ store: 'Kroger', price: 3.49 }, { store: 'Walmart', price: 3.29 }]);
    const [kroger, walmart] = priceHistory;
    expect(walmart.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const lines = cardOf(page, 'Oats').locator('.price-history > span');
    const expected = [
      'Last paid',
      `Kroger: $3.49 on ${kroger.date}`,
      `Walmart: $3.29 on ${walmart.date}`,
      `Cheapest I've paid: $3.29 at Walmart (${walmart.date})`,
    ];
    await expect(lines).toHaveText(expected);
    await openItems(page);
    await expect(lines).toHaveText(expected);

    const raised = await editPrice(page, 'Oats', 'Kroger', '3.59');
    expect(raised.priceHistory).toHaveLength(3);
    await expect(lines.nth(1)).toHaveText(`Kroger: $3.59 on ${raised.priceHistory[2].date}`);
  });

  test('names a price without a store "No store" (AC-5)', async ({ signedInPage: page }) => {
    await openItems(page);
    await fillAndSettle(page.locator('#pantry-name'), 'Market Eggs');
    await fillAndSettle(page.locator('#pantry-price'), '1.99');
    const { priceHistory: [{ date }] } = await save(page, 'POST', 'Add item');

    await expect(cardOf(page, 'Market Eggs').locator('.price-history > span')).toHaveText([
      'Last paid', `No store: $1.99 on ${date}`, `Cheapest I've paid: $1.99 at No store (${date})`,
    ]);
  });

  test('shows nothing for items without a usable history (AC-3)', async ({ signedInPage: page, api, account }) => {
    for (const name of ['Missing', 'Null', 'Text']) await seedPantryItem(api, account.token, { name });
    // The API always writes an array now, so older records are made in the answer.
    await page.route(/\/api\/ingredients\b/, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const old = { Missing: undefined, Null: null, Text: 'x' };
      await route.fulfill({
        response,
        json: { ...body, ingredients: body.ingredients.map((i) => ({ ...i, priceHistory: old[i.name] })) },
      });
    });
    await page.goto('/items');
    await expect(page.locator('.meal-card')).toHaveCount(3);
    await expect(page.locator('.price-history')).toHaveCount(0);
  });

  test('fits a phone screen with three stores, one a long word (AC-8)', async ({
    signedInPage: page, api, account,
  }) => {
    const auth = { headers: { authorization: `Bearer ${account.token}` } };
    const item = await seedPantryItem(api, account.token, { name: 'Rice', store: 'Kroger', productUrl: '' });
    for (const store of ['Walmart', 'S'.repeat(60)]) {
      const response = await api.put(`/api/ingredient?id=${item.id}`, { ...auth, data: { ...item, store } });
      expect(response.status()).toBe(200);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/items');
    // The label, three stores and the cheapest.
    await expect(page.locator('.price-history > span')).toHaveCount(5);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBe(clientWidth);
  });
});
