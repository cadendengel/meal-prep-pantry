import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { ocrAssetsPlugin } from './scripts/vite-ocr-assets.js';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), ocrAssetsPlugin()],
  server: {
    port: 3000,
  },
});
