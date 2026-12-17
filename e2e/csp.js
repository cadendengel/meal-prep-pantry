import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Run a page under the Content-Security-Policy that vercel.json sends in
 * production.
 *
 * The Vite dev server ignores vercel.json, so without this a CSP that misses
 * an origin would only break barcode lookup or OCR in production. Opt in per
 * spec: the rest of the suite runs without a policy.
 */

const VERCEL_JSON = fileURLToPath(new URL('../vercel.json', import.meta.url));

/**
 * Read the production CSP from vercel.json.
 *
 * @returns {string} The Content-Security-Policy value for `/(.*)`
 */
export function readProductionCsp() {
  const config = JSON.parse(readFileSync(VERCEL_JSON, 'utf8'));
  const entry = (config.headers || []).find((h) => h.source === '/(.*)');
  const header = entry && entry.headers.find((h) => h.key === 'Content-Security-Policy');
  if (!header) throw new Error('vercel.json has no Content-Security-Policy for /(.*)');
  return header.value;
}

/**
 * The production CSP adjusted for the Vite dev server.
 *
 * The dev server injects an inline React-refresh preamble <script> and adds
 * CSS as inline <style> tags; the production build has neither (the unit
 * test lib/__tests__/vercelHeaders.test.js checks dist/index.html). So
 * 'unsafe-inline' is added to script-src and style-src only, and every other
 * directive is the production value unchanged.
 *
 * @returns {string} The policy to send from the dev server
 */
export function devCsp() {
  return readProductionCsp()
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (/^(script-src|style-src)\s/.test(part) ? `${part} 'unsafe-inline'` : part))
    .join('; ');
}

/**
 * Install the CSP on every document response of `page` and collect
 * violations.
 *
 * Call it before the navigation that must be covered. Other routes, such as
 * the Open Food Facts stub, keep answering: non-document requests fall back
 * to them.
 *
 * @param {import('@playwright/test').Page} page - The page under test
 * @returns {Promise<{violations: Array<string|object>}>} Violations seen so far, updated live
 */
export async function installProductionCsp(page) {
  const policy = devCsp();
  const violations = [];

  await page.exposeFunction('__reportCspViolation', (violation) => {
    violations.push(violation);
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__reportCspViolation({
        directive: e.violatedDirective,
        blocked: e.blockedURI,
        source: e.sourceFile,
      });
    });
  });
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text());
  });

  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    return route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': policy },
    });
  });

  return { violations };
}
