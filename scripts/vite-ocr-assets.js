import fs from 'node:fs';
import path from 'node:path';

/**
 * Copy the files tesseract.js loads at scan time into public/tesseract/.
 *
 * Without them tesseract.js fetches its worker, WebAssembly core and English
 * language data from cdn.jsdelivr.net, which leaks a request to a third party
 * and fails when that CDN is down, blocked or the device is offline. Copied
 * here, they are served from /tesseract/ on the app's own origin, by Vite in
 * development and from dist/ in production. The folder is git-ignored, so the
 * copies always match the installed packages.
 *
 * @param {string} root - The project root (where node_modules lives)
 * @returns {string[]} The files copied, as absolute destination paths
 */
function copyOcrAssets(root) {
  const modules = path.join(root, 'node_modules');
  const coreDir = path.join(modules, 'tesseract.js-core');
  const dest = path.join(root, 'public', 'tesseract');

  const missing = (file) => new Error(
    `ocr-assets: missing ${file}; run npm ci so label scanning has its files`
  );

  if (!fs.existsSync(coreDir)) throw missing(coreDir);
  // Every variant, so tesseract.js can still pick the SIMD or LSTM build the
  // browser supports. The pattern also matches the *.wasm.js files, which are
  // the ones it loads when corePath is a folder.
  const coreFiles = fs.readdirSync(coreDir)
    .filter((name) => /^tesseract-core.*\.(js|wasm)$/.test(name))
    .map((name) => path.join(coreDir, name));
  if (coreFiles.length === 0) throw missing(path.join(coreDir, 'tesseract-core*.wasm.js'));

  const sources = [
    path.join(modules, 'tesseract.js', 'dist', 'worker.min.js'),
    ...coreFiles,
    path.join(modules, '@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz'),
  ];
  for (const source of sources) {
    if (!fs.existsSync(source)) throw missing(source);
  }

  fs.mkdirSync(dest, { recursive: true });
  return sources.map((source) => {
    const target = path.join(dest, path.basename(source));
    fs.copyFileSync(source, target);
    return target;
  });
}

/**
 * Vite plugin that puts the OCR files in public/tesseract/ before dev and build.
 *
 * The copy runs in configResolved as well as buildStart: the dev server lists
 * the files in public/ once, before buildStart, and serves only those, so on
 * a fresh checkout a copy made only in buildStart would 404 until a restart.
 * buildStart then skips the second copy in the same process.
 *
 * @returns {import('vite').Plugin} The plugin
 */
export function ocrAssetsPlugin() {
  let root = process.cwd();
  let copied = false;

  const copyOnce = () => {
    if (copied) return;
    copyOcrAssets(root);
    copied = true;
  };

  return {
    name: 'ocr-assets',
    configResolved(config) {
      root = config.root;
      copyOnce();
    },
    buildStart() {
      copyOnce();
    },
  };
}
