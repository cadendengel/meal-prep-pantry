import { test, expect, seedPantryItem } from '../fixtures.js';

// FAC-530 serves the Kroger lookups on GET /api/product (?zip= for stores,
// ?upc=&locationId= for a price). The e2e server has no Kroger keys, so these
// specs stub those two queries; the one unstubbed test sees the real 503.

const EGGS = {
  name: 'Large Eggs',
  brand: 'Kroger',
  barcode: '0001111060903',
  price: 4.29,
  productUrl: '',
};

const STORES = [
  {
    locationId: '01400943', chain: 'KROGER', name: 'Kroger Downtown',
    address: '100 Main St', city: 'Cincinnati', state: 'OH', zipCode: '45202',
  },
  {
    locationId: '01400376', chain: 'KROGER', name: 'Kroger Over-the-Rhine',
    address: '1420 Vine St', city: 'Cincinnati', state: 'OH', zipCode: '45202',
  },
];

const DOWNTOWN = { locationId: '01400943', name: 'Kroger Downtown', address: '100 Main St' };

const isZipQuery = (url) => url.pathname === '/api/product' && url.searchParams.has('zip');
const isPriceQuery = (url) => url.pathname === '/api/product' && url.searchParams.has('upc');
const isKroger = (url) => isZipQuery(url) || isPriceQuery(url);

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

async function stubStores(page, status, body) {
  await page.route(isZipQuery, (route) => route.fulfill({ status, json: body }));
}

async function stubPrice(page, status, body) {
  const seen = [];
  await page.route(isPriceQuery, (route) => {
    seen.push(new URL(route.request().url()));
    return route.fulfill({ status, json: body });
  });
  return seen;
}

async function chooseStore(page, store = DOWNTOWN) {
  await page.evaluate((value) => localStorage.setItem('kroger.store', JSON.stringify(value)), store);
}

test.describe('Kroger store and price', () => {
  test('choose a store by ZIP, see it after a reload, and clear it (AC-1)', async ({ signedInPage: page }) => {
    const zips = [];
    await page.route(isZipQuery, (route) => {
      zips.push(new URL(route.request().url()).searchParams.get('zip'));
      return route.fulfill({ status: 200, json: { locations: STORES } });
    });
    await page.goto('/settings');

    await expect(page.getByRole('heading', { name: 'Kroger store', exact: true })).toBeVisible();
    const zip = page.getByLabel('ZIP code', { exact: true });
    await expect(zip).toHaveAttribute('inputmode', 'numeric');
    await zip.fill('45202');
    await page.getByRole('button', { name: 'Find stores', exact: true }).click();

    const list = page.locator('.kroger-stores');
    await expect(list.locator('li')).toHaveCount(2);
    await expect(list.locator('li').first()).toContainText('Kroger Downtown');
    await expect(list.locator('li').first()).toContainText('100 Main St, Cincinnati');
    expect(zips).toEqual(['45202']);

    await list.locator('li').nth(1).getByRole('button', { name: /Use this store/ }).click();
    await expect(page.getByText('Current store: Kroger Over-the-Rhine, 1420 Vine St')).toBeVisible();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('kroger.store')));
    expect(saved).toEqual({ locationId: '01400376', name: 'Kroger Over-the-Rhine', address: '1420 Vine St' });

    await page.reload();
    await expect(page.getByText('Current store: Kroger Over-the-Rhine, 1420 Vine St')).toBeVisible();

    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(page.getByText(/Current store:/)).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('kroger.store'))).toBeNull();
  });

  test('an empty result says no stores were found', async ({ signedInPage: page }) => {
    await stubStores(page, 200, { locations: [] });
    await page.goto('/settings');
    await page.getByLabel('ZIP code', { exact: true }).fill('99950');
    await page.getByRole('button', { name: 'Find stores', exact: true }).click();
    await expect(page.locator('.toast-error').last()).toContainText('No Kroger-family stores near that ZIP.');
    await expect(page.locator('.kroger-stores')).toHaveCount(0);
  });

  test('store search errors show the API message as a toast', async ({ signedInPage: page }) => {
    const answers = [
      [400, 'Enter a 5-digit ZIP code'],
      [429, 'Too many Kroger lookups. Please try again later.'],
      [502, 'Kroger lookup failed'],
      [503, 'Kroger is busy, try again later'],
    ];
    let next = 0;
    await page.route(isZipQuery, (route) => {
      const [status, error] = answers[next];
      next += 1;
      return route.fulfill({ status, json: { error } });
    });
    await page.goto('/settings');
    await page.getByLabel('ZIP code', { exact: true }).fill('4520');
    for (const [, message] of answers) {
      await page.getByRole('button', { name: 'Find stores', exact: true }).click();
      await expect(page.locator('.toast-error').last()).toContainText(message);
    }

    await page.unroute(isZipQuery);
    await page.route(isZipQuery, (route) => route.abort('failed'));
    await page.getByRole('button', { name: 'Find stores', exact: true }).click();
    // The browser's own network error text (Chromium: 'Failed to fetch').
    await expect(page.locator('.toast-error').last()).toContainText(/Failed to fetch|Could not reach Kroger/);
    await expect(page.getByRole('button', { name: 'Find stores', exact: true })).toBeEnabled();
  });

  test('the real server without Kroger keys says lookup is not configured (AC-5)', async ({ signedInPage: page }) => {
    await page.goto('/settings');
    await page.getByLabel('ZIP code', { exact: true }).fill('45202');
    await page.getByRole('button', { name: 'Find stores', exact: true }).click();
    await expect(page.locator('.toast-error').last()).toContainText('Kroger lookup is not configured');
  });

  test('price with and without a sale, and the saved price untouched (AC-2, AC-7)', async ({
    signedInPage: page, api, account,
  }) => {
    const item = await seedPantryItem(api, account.token, EGGS);
    await chooseStore(page);
    const writes = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET' && new URL(request.url()).pathname.startsWith('/api/ingredient')) {
        writes.push(`${request.method()} ${request.url()}`);
      }
    });

    let answer = { found: true, regularPrice: 3.49, promoPrice: 2.99 };
    const seen = [];
    await page.route(isPriceQuery, (route) => {
      seen.push(new URL(route.request().url()));
      return route.fulfill({ status: 200, json: { product: answer } });
    });
    await page.goto('/items');

    const eggs = card(page, 'Large Eggs');
    await eggs.getByRole('button', { name: 'Kroger price', exact: true }).click();
    await expect(eggs.locator('.kroger-price')).toHaveText('Kroger Kroger Downtown: $3.49 (sale $2.99)');
    expect(seen[0].searchParams.get('upc')).toBe('0001111060903');
    expect(seen[0].searchParams.get('locationId')).toBe('01400943');

    answer = { found: true, regularPrice: 3.49, promoPrice: null };
    await eggs.getByRole('button', { name: 'Kroger price', exact: true }).click();
    await expect(eggs.locator('.kroger-price')).toHaveText('Kroger Kroger Downtown: $3.49');

    // AC-7: the item's own price is still shown and still stored.
    await expect(eggs).toContainText('$4.29 per container');
    expect(writes).toEqual([]);
    const response = await api.get('/api/ingredients', { headers: { authorization: `Bearer ${account.token}` } });
    const body = await response.json();
    const list = body.ingredients ?? body;
    expect(list.find((i) => i.id === item.id).price).toBe(4.29);
  });

  test('a product Kroger does not carry says Not found at the store (AC-3)', async ({
    signedInPage: page, api, account,
  }) => {
    await seedPantryItem(api, account.token, EGGS);
    await chooseStore(page);
    await stubPrice(page, 200, { product: { found: false } });
    await page.goto('/items');

    const eggs = card(page, 'Large Eggs');
    await eggs.getByRole('button', { name: 'Kroger price', exact: true }).click();
    await expect(eggs.locator('.kroger-price')).toHaveText('Not found at Kroger Downtown');
  });

  test('the button is disabled while the lookup runs', async ({ signedInPage: page, api, account }) => {
    await seedPantryItem(api, account.token, EGGS);
    await chooseStore(page);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route(isPriceQuery, async (route) => {
      await held;
      await route.fulfill({ status: 200, json: { product: { found: true, regularPrice: 3.49, promoPrice: null } } });
    });
    await page.goto('/items');

    const button = card(page, 'Large Eggs').getByRole('button', { name: 'Kroger price', exact: true });
    await button.click();
    await expect(button).toBeDisabled();
    release();
    await expect(button).toBeEnabled();
    await expect(card(page, 'Large Eggs').locator('.kroger-price')).toHaveText('Kroger Kroger Downtown: $3.49');
  });

  for (const [label, raw] of [
    ['nothing saved', null],
    ['a value that is not JSON', 'not json'],
    ['an old-shaped value', '{"foo":1}'],
  ]) {
    test(`with ${label}, the button asks for a store and sends no request (AC-4)`, async ({
      signedInPage: page, api, account,
    }) => {
      await seedPantryItem(api, account.token, EGGS);
      await page.evaluate((value) => {
        if (value === null) localStorage.removeItem('kroger.store');
        else localStorage.setItem('kroger.store', value);
      }, raw);
      const krogerRequests = [];
      page.on('request', (request) => {
        if (isKroger(new URL(request.url()))) krogerRequests.push(request.url());
      });
      await page.goto('/items');

      const eggs = card(page, 'Large Eggs');
      await eggs.getByRole('button', { name: 'Kroger price', exact: true }).click();
      await expect(page.locator('.toast-error').last()).toContainText('Choose a Kroger store in Settings first.');
      await expect(eggs.locator('.kroger-price')).toHaveCount(0);
      expect(krogerRequests).toEqual([]);
    });
  }

  test('a price lookup error shows the API message', async ({ signedInPage: page, api, account }) => {
    await seedPantryItem(api, account.token, EGGS);
    await chooseStore(page);
    await stubPrice(page, 503, { error: 'Kroger lookup is not configured' });
    await page.goto('/items');

    const eggs = card(page, 'Large Eggs');
    await eggs.getByRole('button', { name: 'Kroger price', exact: true }).click();
    await expect(page.locator('.toast-error').last()).toContainText('Kroger lookup is not configured');
    await expect(eggs.locator('.kroger-price')).toHaveCount(0);
    await expect(eggs.getByRole('button', { name: 'Kroger price', exact: true })).toBeEnabled();
  });

  test('items without a barcode show no Kroger price button (AC-6)', async ({ signedInPage: page, api, account }) => {
    await seedPantryItem(api, account.token, EGGS);
    await seedPantryItem(api, account.token, { ...EGGS, name: 'Loose Apples', barcode: '' });
    const response = await api.post('/api/ingredients', {
      headers: { authorization: `Bearer ${account.token}` },
      data: { name: 'Bare Item' },
    });
    expect(response.status()).toBe(201);
    await page.goto('/items');

    await expect(card(page, 'Large Eggs').getByRole('button', { name: 'Kroger price', exact: true })).toBeVisible();
    await expect(card(page, 'Loose Apples').getByRole('button', { name: 'Kroger price', exact: true })).toHaveCount(0);
    await expect(card(page, 'Bare Item').getByRole('button', { name: 'Kroger price', exact: true })).toHaveCount(0);
  });

  test('Settings with stores listed and Items with a price fit 390 px (AC-8)', async ({
    signedInPage: page, api, account,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const longStore = {
      ...STORES[1],
      locationId: '01400999',
      name: 'Kroger Marketplace Supercenter With A Very Long Name',
      address: '12345 Extraordinarily Long Boulevard Northeast Suite 100',
    };
    await stubStores(page, 200, { locations: [...STORES, longStore] });
    await page.goto('/settings');
    await page.getByLabel('ZIP code', { exact: true }).fill('45202');
    await page.getByRole('button', { name: 'Find stores', exact: true }).click();
    await expect(page.locator('.kroger-stores li')).toHaveCount(3);
    await page.locator('.kroger-stores li').nth(2).getByRole('button', { name: /Use this store/ }).click();
    await expect(page.getByText(/Current store: Kroger Marketplace/)).toBeVisible();
    await expectNoSideScroll(page);

    await seedPantryItem(api, account.token, EGGS);
    await stubPrice(page, 200, { product: { found: true, regularPrice: 3.49, promoPrice: 2.99 } });
    await page.goto('/items');
    const eggs = card(page, 'Large Eggs');
    await eggs.getByRole('button', { name: 'Kroger price', exact: true }).click();
    await expect(eggs.locator('.kroger-price')).toContainText('(sale $2.99)');
    await expectNoSideScroll(page);
  });
});
