// The product URL check shared by the API and the front end. Keep this file
// free of imports, so that Vite can bundle it.

/**
 * Check that a product URL is a well-formed http(s) URL.
 *
 * `new URL()` alone is not enough. It accepts `javascript:alert(1)` and
 * `data:text/html,...`, and the client renders this value into an anchor href.
 *
 * @param {string} value - Raw URL string
 * @returns {boolean} True if the URL is safe to store and render
 */
export function isSafeHttpUrl(value) {
  if (!value || typeof value !== 'string') {
    return false;
  }

  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}
