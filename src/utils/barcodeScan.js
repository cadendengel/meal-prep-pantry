import { expandUpcE, hasValidCheckDigit } from '../../lib/gtin.js';
import { fitWithin } from './imageSize.js';

/**
 * Read a grocery barcode from a photo, in the browser.
 *
 * Where the browser has a usable BarcodeDetector (Chrome on Android and
 * macOS) it is used. Everywhere else, iPhone Safari included, the ZXing
 * WebAssembly reader is loaded on demand. Its .wasm is served from this
 * site: the CSP allows 'self' only, and the package's default is a CDN.
 */

/** Formats asked of BarcodeDetector, in its names. */
const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf'];

/** Formats asked of ZXing, in its names. */
const ZXING_FORMATS = ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'ITF14'];

/** ZXing format names mapped to BarcodeDetector's. */
const ZXING_TO_NATIVE = {
  EAN13: 'ean_13',
  EAN8: 'ean_8',
  UPCA: 'upc_a',
  UPCE: 'upc_e',
  ITF14: 'itf',
};

let nativeUsable = null;
let zxingLoader = null;

/**
 * Report whether the browser's BarcodeDetector can read grocery codes.
 * getSupportedFormats() is async, so this returns a Promise.
 *
 * @returns {Promise<boolean>} True when it exists and reads EAN-13 and UPC-A
 */
export function isNativeDetectorUsable() {
  if (!nativeUsable) {
    nativeUsable = (async () => {
      const Detector = typeof window !== 'undefined' ? window.BarcodeDetector : undefined;
      if (!Detector || typeof Detector.getSupportedFormats !== 'function') return false;
      try {
        const formats = await Detector.getSupportedFormats();
        return Array.isArray(formats) && formats.includes('ean_13') && formats.includes('upc_a');
      } catch {
        return false;
      }
    })();
  }
  return nativeUsable;
}

/**
 * Load the ZXing reader with its .wasm from this site. Both imports stay in
 * here so neither lands in the main bundle. A failed load is not cached, so
 * the next photo tries again.
 *
 * @returns {Promise<Function>} The package's readBarcodes
 */
function loadZxing() {
  if (!zxingLoader) {
    zxingLoader = (async () => {
      try {
        const [{ prepareZXingModule, readBarcodes }, { default: wasmUrl }] = await Promise.all([
          import('zxing-wasm/reader'),
          import('zxing-wasm/reader/zxing_reader.wasm?url'),
        ]);
        // Without this override the package fetches the .wasm from jsDelivr.
        await prepareZXingModule({
          overrides: {
            locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
          },
          fireImmediately: true,
        });
        return readBarcodes;
      } catch (cause) {
        zxingLoader = null;
        const error = new Error('The barcode reader could not load.');
        error.code = 'decoder-load';
        error.cause = cause;
        throw error;
      }
    })();
  }
  return zxingLoader;
}

function isImageData(source) {
  return Boolean(source) && typeof source.width === 'number' && typeof source.height === 'number'
    && source.data && typeof source.data.length === 'number' && typeof source.getContext !== 'function';
}

function isBlob(source) {
  return typeof Blob !== 'undefined' && source instanceof Blob;
}

/**
 * Turn the source into something BarcodeDetector and a canvas accept,
 * scaled down to fitWithin's limit. ImageData is passed through unscaled.
 *
 * @returns {Promise<object|null>} A drawable or ImageData, or null when the file is not an image
 */
async function prepareSource(source) {
  if (isImageData(source)) return source;

  let drawable = source;
  if (isBlob(source)) {
    try {
      drawable = await createImageBitmap(source);
    } catch {
      return null;
    }
  }

  const width = drawable.width;
  const height = drawable.height;
  const size = fitWithin(width, height);
  if (size.width === width && size.height === height) return drawable;

  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  canvas.getContext('2d').drawImage(drawable, 0, 0, size.width, size.height);
  return canvas;
}

/** Pixels of a drawable, for ZXing. */
function toImageData(drawable) {
  if (isImageData(drawable)) return drawable;
  let canvas = drawable;
  if (typeof drawable.getContext !== 'function') {
    canvas = document.createElement('canvas');
    canvas.width = drawable.width;
    canvas.height = drawable.height;
    canvas.getContext('2d').drawImage(drawable, 0, 0);
  }
  return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
}

/**
 * The 12-digit UPC-A of a UPC-E result. BarcodeDetector gives the 8 printed
 * digits; the zxing-wasm reader (3.x) gives the code already expanded, as 13
 * digits with a leading 0 ('0042100005264' for '04252614').
 */
function upcEToUpcA(text) {
  if (/^\d{8}$/.test(text)) return expandUpcE(text);
  if (/^0\d{12}$/.test(text)) return text.slice(1);
  if (/^\d{12}$/.test(text)) return text;
  return null;
}

/**
 * Keep a result only when it is a grocery code with a valid check digit.
 * A UPC-E is expanded to its UPC-A first.
 */
function normalize(text, format) {
  if (typeof text !== 'string' || !format) return null;
  const digits = format === 'upc_e' ? upcEToUpcA(text) : text;
  if (!digits || !/^\d+$/.test(digits) || !hasValidCheckDigit(digits)) return null;
  return { text: digits, format };
}

async function detectNative(drawable) {
  const supported = await window.BarcodeDetector.getSupportedFormats();
  const formats = NATIVE_FORMATS.filter((f) => supported.includes(f));
  const detector = new window.BarcodeDetector({ formats });
  const found = await detector.detect(drawable);
  for (const result of found || []) {
    const normalized = normalize(result.rawValue, result.format);
    if (normalized) return normalized;
  }
  return null;
}

async function detectZxing(drawable) {
  const readBarcodes = await loadZxing();
  const results = await readBarcodes(toImageData(drawable), {
    formats: ZXING_FORMATS,
    tryHarder: true,
    maxNumberOfSymbols: 1,
  });
  for (const result of results || []) {
    const normalized = normalize(result.text, ZXING_TO_NATIVE[result.format]);
    if (normalized) return normalized;
  }
  return null;
}

/**
 * Read one UPC-A, UPC-E, EAN-13, EAN-8 or ITF-14 barcode from an image.
 *
 * @param {Blob|ImageBitmap|HTMLCanvasElement|ImageData} source - The photo
 * @returns {Promise<{text: string, format: string}|null>} The code (a UPC-E
 *   expanded to 12 digits) and its BarcodeDetector format name, or null when
 *   none is found or the file is not an image
 * @throws {Error} With code 'decoder-load' when the ZXing reader cannot load
 */
export async function decodeBarcodeFromImage(source) {
  const drawable = await prepareSource(source);
  if (!drawable) return null;

  if (await isNativeDetectorUsable()) {
    try {
      return await detectNative(drawable);
    } catch {
      // The detector failed (not "found nothing"): try ZXing instead.
    }
  }
  return detectZxing(drawable);
}

/**
 * Report whether the browser can open a camera. navigator.mediaDevices is
 * missing on an http page (not a secure context) and in old browsers.
 *
 * @returns {boolean} True when navigator.mediaDevices.getUserMedia exists
 */
export function canUseCamera() {
  return typeof navigator !== 'undefined' && Boolean(navigator)
    && Boolean(navigator.mediaDevices)
    && typeof navigator.mediaDevices.getUserMedia === 'function';
}

/**
 * The message shown when the camera scanner cannot run.
 *
 * @param {Error|DOMException|null|undefined} error - From getUserMedia or the decoder
 * @returns {string} A sentence that names a way to go on
 */
export function cameraErrorMessage(error) {
  const name = error && error.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera access was denied. Use Scan a barcode photo, or type the number.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No camera found. Use Scan a barcode photo, or type the number.';
  }
  if (error && error.code === 'decoder-load') {
    return 'The barcode reader could not load. Type the number instead.';
  }
  return 'The camera could not start. Use Scan a barcode photo, or type the number.';
}
