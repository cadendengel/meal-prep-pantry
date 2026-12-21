import { fitWithin } from './imageSize.js';

// tesseract.js is loaded only when a label is scanned, and its worker, cores
// and English data come from /tesseract/ on this site (copied there by
// scripts/vite-ocr-assets.js) instead of a third-party CDN. The worker runs
// from a blob URL, where relative paths do not resolve, so the paths are
// absolute, built from the page's origin when the scan runs.
const OCR_ASSET_PREFIX = '/tesseract/';

function ocrAssetPaths() {
  const base = `${window.location.origin}${OCR_ASSET_PREFIX}`;
  return { workerPath: `${base}worker.min.js`, corePath: base, langPath: base };
}

/** Shown when a label was read but no nutrition values were found in it. */
export const LABEL_UNREADABLE_MESSAGE =
  'Could not read nutrition values from that image. Try the barcode lookup, or type the values in.';

/**
 * Read the text on a nutrition label photo with Tesseract.
 *
 * Rejects with an Error whose message is worded for a toast:
 * 'That file is not an image.' or 'Could not process the image: {reason}'.
 * The worker is terminated whether recognition succeeds or fails.
 *
 * @param {File} file - The photo
 * @param {{ onProgress?: (percent: number) => void }} [options]
 * @returns {Promise<string>} The recognized text
 */
export async function recognizeLabelText(file, { onProgress } = {}) {
  if (!file.type.startsWith('image/')) {
    throw new Error('That file is not an image.');
  }

  let worker = null;

  try {
    const imageUrl = URL.createObjectURL(file);
    const canvas = document.createElement('canvas');
    try {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('Failed to load image'));
        img.src = imageUrl;
      });

      // A phone photo is far larger than OCR needs, and recognizing it at
      // full size is slow and memory-hungry.
      const { width, height } = fitWithin(img.naturalWidth || img.width, img.naturalHeight || img.height);
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
    } finally {
      // The URL keeps the file in memory until released, decodable or not.
      URL.revokeObjectURL(imageUrl);
    }

    const { createWorker } = await import('tesseract.js');
    worker = await createWorker('eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text') onProgress?.(Math.round(m.progress * 100));
      },
      ...ocrAssetPaths(),
    });

    const { data: { text } } = await worker.recognize(canvas);
    return text;
  } catch (error) {
    console.error('Could not process the image:', error);
    // tesseract.js rejects with a plain string, or nothing, which has no
    // message and is not worded for a user.
    const reason = error?.message || (worker ? 'the scanner could not read it' : 'the scanner could not load');
    throw new Error(`Could not process the image: ${reason}`, { cause: error });
  } finally {
    // A worker holds a WebAssembly instance and a thread. Terminating it
    // only on the success path leaks one per failed scan, and a few bad
    // photos in a row are exactly when that happens.
    if (worker) {
      try {
        await worker.terminate();
      } catch (terminateError) {
        console.error('Could not terminate the OCR worker:', terminateError);
      }
    }
  }
}
