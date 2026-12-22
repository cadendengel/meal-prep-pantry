import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * The security headers Vercel sends on every path.
 *
 * The dev server and the e2e suite ignore vercel.json, so a wrong value here
 * would only show up in production. These checks pin the exact values, and
 * check that the built page can run under script-src/style-src 'self'.
 */

const VERCEL_JSON = fileURLToPath(new URL('../../vercel.json', import.meta.url));
const DIST_INDEX = fileURLToPath(new URL('../../dist/index.html', import.meta.url));

const EXPECTED_CSP = "default-src 'self'; "
  + "script-src 'self' 'wasm-unsafe-eval'; "
  + "worker-src 'self' blob:; "
  + "connect-src 'self'; "
  + "img-src 'self' data: blob: https:; "
  + "style-src 'self'; "
  + "font-src 'self'; "
  + "manifest-src 'self'; "
  + "object-src 'none'; "
  + "base-uri 'self'; "
  + "form-action 'self'; "
  + "frame-ancestors 'none'";

const EXPECTED_HEADERS = {
  'Content-Security-Policy': EXPECTED_CSP,
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
  // The camera scanner needs the camera on this site only; nothing uses the microphone or location.
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
};

const config = JSON.parse(readFileSync(VERCEL_JSON, 'utf8'));

/** The `/(.*)` header entry, or undefined. */
function catchAllEntry() {
  return (config.headers || []).find((entry) => entry.source === '/(.*)');
}

/** The CSP split into { directive: [tokens] }. */
function cspDirectives() {
  const csp = catchAllEntry().headers.find((h) => h.key === 'Content-Security-Policy').value;
  const directives = {};
  for (const part of csp.split(';')) {
    const [name, ...tokens] = part.trim().split(/\s+/);
    if (name) directives[name] = tokens;
  }
  return directives;
}

describe('vercel.json security headers', () => {
  it('has a header entry for every path', () => {
    expect(catchAllEntry()).toBeDefined();
  });

  it('sends the five headers with their exact values', () => {
    const sent = Object.fromEntries(catchAllEntry().headers.map((h) => [h.key, h.value]));
    expect(sent).toEqual(EXPECTED_HEADERS);
  });

  it('has a strict CSP', () => {
    const directives = cspDirectives();
    expect(directives['frame-ancestors']).toEqual(["'none'"]);
    expect(directives['object-src']).toEqual(["'none'"]);
    expect(directives['default-src']).toEqual(["'self'"]);
    expect(directives['base-uri']).toEqual(["'self'"]);
    // Barcode lookups go through /api/product, so the browser calls only its own origin.
    expect(directives['connect-src']).toEqual(["'self'"]);

    // Compare whole tokens: 'wasm-unsafe-eval' contains the text unsafe-eval.
    const tokens = Object.values(directives).flat();
    expect(tokens).not.toContain("'unsafe-inline'");
    expect(tokens).not.toContain("'unsafe-eval'");
    // No CDN: a package on a third-party host could otherwise run as same-origin script.
    // No third-party origin is allowed anywhere (img-src's bare https: is a scheme, not a host).
    const hosts = tokens.filter((t) => /^[a-z][a-z0-9+.-]*:\/\//i.test(t) || /\.[a-z]{2,}$/i.test(t));
    expect(hosts).toEqual([]);
    expect(directives['script-src']).toEqual(["'self'", "'wasm-unsafe-eval'"]);
  });

  it('leaves the build settings and rewrites unchanged', () => {
    expect(Object.keys(config).slice(0, 5))
      .toEqual(['version', 'buildCommand', 'outputDirectory', 'framework', 'rewrites']);
    expect(config.version).toBe(2);
    expect(config.buildCommand).toBe('npm run build');
    expect(config.outputDirectory).toBe('dist');
    expect(config.framework).toBe('vite');
    expect(config.rewrites).toEqual([
      { source: '/api/meals/:id', destination: '/api/meal?id=:id' },
      { source: '/api/ingredients/:id', destination: '/api/ingredient?id=:id' },
      { source: '/(.*)', destination: '/index.html' },
    ]);
  });

  // CI builds first, so a missing file there is a fault, not a reason to skip.
  it.skipIf(!existsSync(DIST_INDEX) && !process.env.CI)(
    'dist/index.html has no inline script or style (skipped in a local run only, when dist/index.html is missing)',
    () => {
      expect(existsSync(DIST_INDEX), 'dist/index.html is missing: run npm run build before the unit tests').toBe(true);
      const html = readFileSync(DIST_INDEX, 'utf8');
      const scripts = html.match(/<script\b[^>]*>/gi) || [];
      expect(scripts.length).toBeGreaterThan(0);
      for (const tag of scripts) {
        expect(tag, 'every script must load from a file, not run inline').toMatch(/\ssrc\s*=/i);
      }
      expect(html).not.toMatch(/<style\b/i);
    }
  );
});
