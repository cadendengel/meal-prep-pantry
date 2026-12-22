import { test as base, expect } from '@playwright/test';
import { hasValidCheckDigit } from '../lib/gtin.js';

/**
 * Shared fixtures for the end-to-end suite.
 *
 * Every test gets its own freshly registered account. Tests then run in
 * parallel without seeing each other's meals, and a failure never leaves
 * state that breaks the next run.
 */

let counter = 0;

/**
 * Build an address that can never receive mail.
 *
 * `.invalid` is reserved by RFC 2606 for exactly this.
 *
 * @returns {string} A unique test email address
 */
export function uniqueEmail() {
  counter += 1;
  return `e2e-${Date.now()}-${counter}-${Math.random().toString(36).slice(2, 8)}@example.invalid`;
}

let ipCounter = 0;

/**
 * Build a client address for one registration, sent as x-forwarded-for.
 *
 * Sign-up allows 10 attempts per client IP per hour, and the suite registers
 * hundreds of accounts from one machine against one database. Each
 * registration therefore claims its own address. Playwright loads this module
 * once per worker, so the worker index keeps workers' addresses apart.
 *
 * @returns {string} A unique 10.x.y.z address
 */
export function uniqueClientIp() {
  const worker = Number(process.env.TEST_WORKER_INDEX || 0);
  ipCounter += 1;
  return `10.${worker % 256}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
}

export const TEST_PASSWORD = 'e2e-password-123';

/**
 * A pantry ingredient with a serving size that is not a round number of
 * servings when measured out, which is what the save regression needs.
 */
export const PANTRY_ITEM = {
  name: 'E2E Peanut Butter',
  brand: 'Testbrand',
  barcode: '9999999999994',
  servingSizeQuantity: 32,
  servingSizeUnit: 'g',
  servingsPerContainer: 15,
  caloriesPerServing: 190,
  proteinPerServing: 7,
  carbsPerServing: 8,
  fatPerServing: 16,
  price: 3.5,
  productUrl: 'https://www.heb.com/e2e-peanut-butter',
};

/**
 * An Open Food Facts answer for the e2e product stub, so barcode tests never
 * touch the network and never depend on someone else's data staying the
 * same. Program it under a fresh code with stubOats (or stubProduct).
 */
export const OFF_PRODUCT = {
  status: 1,
  product: {
    code: '9999999999994',
    product_name: 'E2E Stub Oats',
    brands: 'Stubbco, Other',
    serving_size: '40 g',
    nutriments: {
      'energy-kcal_serving': 150,
      proteins_serving: 5,
      carbohydrates_serving: 27,
      fat_serving: 3,
      'energy-kcal_100g': 375,
    },
  },
};

export const test = base.extend({
  /**
   * An API client bound to the test's base URL.
   */
  api: async ({ playwright, baseURL }, use) => {
    const context = await playwright.request.newContext({ baseURL });
    await use(context);
    await context.dispose();
  },

  /**
   * A registered account: { email, token, user }.
   */
  account: async ({ api }, use) => {
    const email = uniqueEmail();
    const response = await api.post('/api/auth/register', {
      headers: { 'x-forwarded-for': uniqueClientIp() },
      data: { name: 'E2E User', email, password: TEST_PASSWORD },
    });
    expect(response.status(), 'registration should succeed').toBe(201);
    const body = await response.json();
    await use({ email, token: body.token, user: body.user });
  },

  /**
   * A page already signed in as `account`.
   *
   * The session is seeded directly rather than typed through the login
   * form, so a test about meals does not fail because login broke. Login
   * itself is covered by auth.spec.js.
   */
  signedInPage: async ({ page, account }, use) => {
    await page.goto('/');
    await page.evaluate(
      ({ token, user }) => {
        localStorage.setItem('token', token);
        localStorage.setItem('user', JSON.stringify(user));
      },
      { token: account.token, user: account.user }
    );
    await use(page);
  },
});

let gtinCounter = 0;

/**
 * Build a fresh, valid EAN-13 for one barcode lookup.
 *
 * The server caches every lookup answer in a products collection that the
 * whole run shares, so a code answered once (even "not found") keeps that
 * answer for every later test. Each test therefore takes its own code.
 * Prefix 2 is GS1's in-store range, so no real product has these codes;
 * the worker index keeps parallel workers apart, as in uniqueClientIp.
 *
 * @returns {string} 13 digits with a valid check digit
 */
export function uniqueGtin() {
  const worker = Number(process.env.TEST_WORKER_INDEX || 0);
  gtinCounter += 1;
  const body = `2${String(worker % 1000).padStart(3, '0')}${String(gtinCounter).padStart(8, '0')}`;
  for (let digit = 0; digit <= 9; digit += 1) {
    if (hasValidCheckDigit(body + digit)) return body + digit;
  }
  throw new Error(`No check digit found for ${body}`);
}

/**
 * Program one answer of the server's product database stub
 * (e2e/product-stub-plugin.js). Do it before the first lookup of the code:
 * the server caches answers for the whole run.
 *
 * @param {import('@playwright/test').APIRequestContext} api - Request context
 * @param {'off' | 'fdc' | 'upc'} source - Which database answers
 * @param {string} code - The code the server asks for (the 13-digit EAN for Open Food Facts)
 * @param {{status?: number, body?: unknown, delayMs?: number}} [answer] - Status, JSON body and delay
 * @returns {Promise<void>} Resolves once the stub has the answer
 */
export async function stubProduct(api, source, code, { status = 200, body, delayMs = 0 } = {}) {
  const response = await api.post(`/__e2e/products/${source}/${code}`, { data: { status, body, delayMs } });
  expect(response.status(), 'product stub should accept the answer').toBe(204);
}

/**
 * Program OFF_PRODUCT (E2E Stub Oats) under a fresh code and return the code.
 *
 * @param {import('@playwright/test').APIRequestContext} api - Request context
 * @param {object} [overrides] - Product fields to change, such as serving_size
 * @param {{delayMs?: number}} [options] - Delay before the stub answers
 * @returns {Promise<string>} The 13-digit code to type
 */
export async function stubOats(api, overrides = {}, { delayMs = 0 } = {}) {
  const code = uniqueGtin();
  await stubProduct(api, 'off', code, {
    body: { ...OFF_PRODUCT, product: { ...OFF_PRODUCT.product, code, ...overrides } },
    delayMs,
  });
  return code;
}

/**
 * Save a pantry ingredient through the API.
 *
 * @param {import('@playwright/test').APIRequestContext} api - Request context
 * @param {string} token - Bearer token
 * @param {object} [overrides] - Fields to change
 * @returns {Promise<object>} The saved ingredient
 */
export async function seedPantryItem(api, token, overrides = {}) {
  const response = await api.post('/api/ingredients', {
    headers: { authorization: `Bearer ${token}` },
    data: { ...PANTRY_ITEM, ...overrides },
  });
  expect(response.status(), 'pantry seed should succeed').toBe(201);
  return (await response.json()).ingredient;
}

/**
 * Save a meal through the API.
 *
 * @param {import('@playwright/test').APIRequestContext} api - Request context
 * @param {string} token - Bearer token
 * @param {object} [overrides] - Fields to change
 * @returns {Promise<object>} The saved meal
 */
export async function seedMeal(api, token, overrides = {}) {
  const response = await api.post('/api/meals', {
    headers: { authorization: `Bearer ${token}` },
    data: {
      name: 'E2E Meal',
      servingsPerMeal: 2,
      ingredients: [
        {
          id: 'seed-1',
          name: PANTRY_ITEM.name,
          servingSizeQuantity: PANTRY_ITEM.servingSizeQuantity,
          servingSizeUnit: PANTRY_ITEM.servingSizeUnit,
          servingsPerContainer: PANTRY_ITEM.servingsPerContainer,
          caloriesPerServing: PANTRY_ITEM.caloriesPerServing,
          proteinPerServing: PANTRY_ITEM.proteinPerServing,
          carbsPerServing: PANTRY_ITEM.carbsPerServing,
          fatPerServing: PANTRY_ITEM.fatPerServing,
          price: PANTRY_ITEM.price,
          productUrl: PANTRY_ITEM.productUrl,
          servingsUsed: 1.5625,
        },
      ],
      ...overrides,
    },
  });
  expect(response.status(), 'meal seed should succeed').toBe(201);
  return (await response.json()).meal;
}

/**
 * A real 2x2 PNG.
 *
 * The upload path draws the file onto a canvas before recognition, so the
 * bytes must decode as an image. Content does not matter, because the OCR
 * result is chosen by the test.
 */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP8//8/AzbAhFVsMEkDAOndA/0ZqAOmAAAAAElFTkSuQmCC',
  'base64'
);

/** A nutrition label as OCR would return it, in full. */
export const OCR_FULL_LABEL = `Nutrition Facts
Serving size 45 g
Servings Per Container 8
Calories 170
Total Fat 3g
Saturated Fat 0.5g
Total Carbohydrate 29g
Dietary Fiber 4g
Protein 6g`;

/**
 * Point the stubbed OCR at a given result before an upload.
 *
 * @param {import('@playwright/test').Page} page - The page under test
 * @param {object} settings - text, throwOnCreate, throwOnRecognize, errorMessage, delayMs
 * @returns {Promise<void>} Resolves once the stub is configured
 */
export async function setOcrResult(page, settings) {
  await page.evaluate((value) => {
    window.__E2E_OCR__ = value;
    window.__E2E_OCR_CALLS__ = [];
  }, settings);
}

/**
 * Read what the stubbed OCR was asked to do.
 *
 * @param {import('@playwright/test').Page} page - The page under test
 * @returns {Promise<Array<{type: string}>>} Recorded calls in order
 */
export async function getOcrCalls(page) {
  return page.evaluate(() => window.__E2E_OCR_CALLS__ || []);
}

/**
 * Upload a file to an ingredient row's hidden label-scan input.
 *
 * @param {import('@playwright/test').Page} page - The page under test
 * @param {{name?: string, mimeType?: string, buffer?: Buffer}} [file] - File to send
 * @returns {Promise<void>} Resolves once the file is set
 */
export async function uploadLabelImage(page, file = {}) {
  await page.locator('.upload-section input[type="file"]').first().setInputFiles({
    name: file.name ?? 'label.png',
    mimeType: file.mimeType ?? 'image/png',
    buffer: file.buffer ?? TINY_PNG,
  });
}

/**
 * Open /items and wait until every request for the saved items has been
 * answered and shown.
 *
 * Items.jsx matches duplicates only against the items already loaded, so a
 * form submitted earlier saves a second copy without asking. React.StrictMode
 * in src/main.jsx also mounts the page twice in development, so the list is
 * asked for twice and a late second answer can overwrite a saved change. A
 * visible card or item count therefore does not mean the page is ready.
 *
 * @param {import('@playwright/test').Page} page - A signed-in page
 * @returns {Promise<void>} Resolves once no list request is pending
 */
export async function openItems(page) {
  let started = 0;
  const pending = new Set();
  const onRequest = (request) => {
    if (request.method() !== 'GET' || new URL(request.url()).pathname !== '/api/ingredients') return;
    started += 1;
    pending.add(request);
  };
  const onDone = (request) => pending.delete(request);
  page.on('request', onRequest);
  page.on('requestfinished', onDone);
  page.on('requestfailed', onDone);
  try {
    await page.goto('/items');
    await expect(async () => {
      expect(started, 'list requests started').toBeGreaterThan(0);
      expect(pending.size, 'list requests pending').toBe(0);
      expect(await page.getByText('Loading items...').count(), 'loading text').toBe(0);
    }).toPass({ timeout: 30_000 });
    // A request can finish before the page has handled its answer. Two frames
    // let React render it.
    await page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    }));
  } finally {
    page.off('request', onRequest);
    page.off('requestfinished', onDone);
    page.off('requestfailed', onDone);
  }
}

/**
 * Fill a control and wait until the value has been committed.
 *
 * These are controlled inputs. `fill` dispatches the event, but the React
 * state a submit handler reads is set during the render that follows.
 * Clicking Save immediately after filling can therefore send the previous
 * value. Reading the value back proves the render happened.
 *
 * Use this wherever a submit follows a fill. Plain `fill` is fine when the
 * test only asserts on what is displayed.
 *
 * @param {import('@playwright/test').Locator} locator - The control
 * @param {string} value - Value to enter
 * @returns {Promise<void>} Resolves once the value is committed
 */
export async function fillAndSettle(locator, value) {
  await locator.fill(value);
  await expect(locator).toHaveValue(value);
}

/**
 * The "Check the product" dialog a barcode lookup opens.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {import('@playwright/test').Locator}
 */
export function productDialog(page) {
  return page.getByRole('dialog', { name: 'Check the product' });
}

/**
 * Wait for the product dialog after a barcode lookup and accept its values.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<void>} Resolves once the dialog has closed
 */
export async function confirmProduct(page) {
  const dialog = productDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Use these values' }).click();
  await expect(dialog).toBeHidden();
}

/**
 * Make GET /api/ingredients answer 500 while `list.down` is true. While
 * `list.held` is a promise, the answer waits for it.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<{down: boolean, held: Promise<void> | null}>}
 */
export async function breakItemList(page) {
  const list = { down: true, held: null };
  await page.route('**/api/ingredients', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    await list.held;
    return list.down
      ? route.fulfill({ status: 500, json: { error: 'E2E list is down' } })
      : route.continue();
  });
  return list;
}

export { expect };
