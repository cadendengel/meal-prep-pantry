import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { vercelApiPlugin } from './e2e/vercel-api-plugin.js';
import { productStubPlugin } from './e2e/product-stub-plugin.js';
import { ocrAssetsPlugin } from './scripts/vite-ocr-assets.js';

// Real OCR is slow and its output varies, so the suite swaps tesseract.js
// for a stub whose result the test chooses. E2E_REAL_OCR=1 keeps the real
// library, which is how the integration itself gets checked.
const stubOcr = process.env.E2E_REAL_OCR !== '1';

// Used only by the end-to-end suite. It is the normal dev config plus an
// emulator that serves api/ the way Vercel functions do, so the tests
// exercise the real handlers against a real database. The product stub
// stands in for Open Food Facts and the other product databases, which the
// server asks through OFF_API_BASE and friends (set by e2e/run.js and serve.js).
export default defineConfig({
  plugins: [react(), productStubPlugin(), vercelApiPlugin(), ocrAssetsPlugin()],
  resolve: {
    alias: stubOcr
      ? { 'tesseract.js': fileURLToPath(new URL('./e2e/stubs/tesseract.js', import.meta.url)) }
      : {},
  },
  // The barcode reader is imported only when a photo is decoded. Pre-bundling
  // it up front stops the dev server re-optimizing on that first import and
  // reloading the page.
  optimizeDeps: { include: ['zxing-wasm/reader'] },
  server: {
    port: Number(process.env.E2E_PORT) || 3210,
    strictPort: true,
    // Vite's CORS middleware runs before plugin middlewares and answers every
    // OPTIONS request itself, so the API emulator would never see it. The app
    // and API share one origin in production too, so there is no CORS layer.
    cors: false,
  },
});
