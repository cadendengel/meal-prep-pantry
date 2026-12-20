import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { ocrAssetsPlugin } from './scripts/vite-ocr-assets.js';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), ocrAssetsPlugin()],
  // The barcode reader is imported only when a photo is decoded. Pre-bundling
  // it up front stops the dev server re-optimizing on that first import and
  // reloading the page.
  optimizeDeps: { include: ['zxing-wasm/reader'] },
  server: {
    port: 3000,
  },
});
