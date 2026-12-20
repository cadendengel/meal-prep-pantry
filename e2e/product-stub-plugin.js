/**
 * A programmable stand-in for the outside product databases, for the e2e
 * server only.
 *
 * Product lookups happen on the server (GET /api/product), so page.route
 * cannot stub them. Instead e2e/run.js and e2e/serve.js point OFF_API_BASE
 * (and FDC_API_BASE, UPCITEMDB_API_BASE) at this plugin's routes, and specs
 * program one answer per code:
 *
 *   POST /__e2e/products/{source}/{code}   JSON {status?, body?, delayMs?}  -> 204
 *
 * and the server's requests are answered from that table:
 *
 *   GET /__e2e/products/off/api/v2/product/{code}.json   (query ignored)
 *   GET /__e2e/products/fdc/...   the code is the first run of 8 to 14 digits
 *   GET /__e2e/products/upc/...   in the path, then in the query
 *
 * An unprogrammed code answers 404, which every source reads as "not found".
 * Sources: off (Open Food Facts), fdc (USDA FoodData Central), upc (UPCitemdb).
 */

const PREFIX = '/__e2e/products/';
const SOURCES = new Set(['off', 'fdc', 'upc']);

// One table for the whole server, keyed `${source}:${code}`.
const answers = new Map();

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function send(res, status, body) {
  res.statusCode = status;
  if (body === undefined) {
    res.end();
    return;
  }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

/**
 * Find the code a source's lookup request asks for.
 *
 * @param {string} source - off, fdc or upc
 * @param {URL} url - The request URL
 * @param {string} rest - The path after /__e2e/products/{source}
 * @returns {string | null} The code, or null when none is in the request
 */
function requestedCode(source, url, rest) {
  if (source === 'off') {
    return rest.match(/^\/api\/v2\/product\/(\d+)\.json$/)?.[1] ?? null;
  }
  return rest.match(/\d{8,14}/)?.[0] ?? url.search.match(/\d{8,14}/)?.[0] ?? null;
}

/**
 * Vite plugin serving the product database stub under /__e2e/products/.
 *
 * @returns {import('vite').Plugin} The plugin
 */
export function productStubPlugin() {
  return {
    name: 'e2e-product-stub',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url.startsWith(PREFIX)) return next();

        const url = new URL(req.url, 'http://localhost');
        const [, source, rest = ''] = url.pathname.slice(PREFIX.length - 1).match(/^\/([^/]+)(\/.*)?$/) || [];
        if (!SOURCES.has(source)) {
          send(res, 400, { error: `Unknown product source '${source}'. Use off, fdc or upc.` });
          return;
        }

        if (req.method === 'POST') {
          const code = rest.match(/^\/(\d{8,14})$/)?.[1];
          if (!code) {
            send(res, 400, { error: 'POST /__e2e/products/{source}/{code} with 8 to 14 digits.' });
            return;
          }
          let program;
          try {
            program = await readJson(req);
          } catch {
            send(res, 400, { error: 'The body must be JSON: {status, body, delayMs}.' });
            return;
          }
          answers.set(`${source}:${code}`, {
            status: Number(program.status) || 200,
            body: program.body ?? null,
            delayMs: Number(program.delayMs) || 0,
          });
          send(res, 204);
          return;
        }

        if (req.method !== 'GET') {
          send(res, 405, { error: 'GET or POST only.' });
          return;
        }

        const code = requestedCode(source, url, rest);
        const answer = code ? answers.get(`${source}:${code}`) : undefined;
        if (!answer) {
          send(res, 404, { status: 0, status_verbose: 'product not found' });
          return;
        }

        const reply = () => {
          // The server under test gives up after 5 s and closes the socket;
          // a slower answer must not write to it.
          if (res.destroyed || res.writableEnded) return;
          send(res, answer.status, answer.body);
        };
        if (answer.delayMs > 0) {
          const timer = setTimeout(reply, answer.delayMs);
          res.on('close', () => clearTimeout(timer));
        } else {
          reply();
        }
      });
    },
  };
}

export default productStubPlugin;
