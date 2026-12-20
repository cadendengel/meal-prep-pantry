import { readFileSync } from 'node:fs';

/**
 * A fake camera for the live barcode scanner, shared by camera-scan.spec.js
 * and csp.spec.js.
 *
 * Init scripts run on the next navigation, so call installCamera before the
 * page.goto that must see it.
 */

const EAN13_PNG = new URL('./fixtures/barcode-ean13.png', import.meta.url);

/** The EAN-13 fixture (9999999999994) as a data: URL; the CSP's img-src allows data:. */
export function ean13DataUrl() {
  return `data:image/png;base64,${readFileSync(EAN13_PNG).toString('base64')}`;
}

/**
 * Replace navigator.mediaDevices.getUserMedia before the app loads.
 *
 * @param {import('@playwright/test').Page} page
 * @param {object} [options]
 * @param {string|null} [options.image] - A data: URL drawn into every frame; null draws a plain white frame
 * @param {string} [options.error] - A DOMException name to reject with (NotAllowedError, NotFoundError...)
 * @param {boolean} [options.noMediaDevices] - Remove navigator.mediaDevices, as on an http page
 *
 * Every track handed out is kept in window.__cameraTracks, and
 * window.__cameraRequests counts getUserMedia calls.
 */
export async function installCamera(page, { image = null, error = null, noMediaDevices = false } = {}) {
  await page.addInitScript((opts) => {
    if (opts.noMediaDevices) {
      // A getter on the prototype: deleting it from navigator does nothing.
      delete Navigator.prototype.mediaDevices;
      return;
    }
    window.__cameraTracks = [];
    window.__cameraRequests = 0;
    const fake = async () => {
      window.__cameraRequests += 1;
      if (opts.error) throw new DOMException('Fake camera error', opts.error);

      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');
      let img = null;
      if (opts.image) {
        img = new Image();
        img.src = opts.image;
        await img.decode();
      }
      const draw = () => {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        if (img) ctx.drawImage(img, (canvas.width - img.width) / 2, (canvas.height - img.height) / 2);
      };
      draw();
      // captureStream only delivers frames while the canvas is redrawn.
      const timer = setInterval(draw, 50);
      const stream = canvas.captureStream(10);
      for (const track of stream.getTracks()) {
        window.__cameraTracks.push(track);
        const stop = track.stop.bind(track);
        track.stop = () => { clearInterval(timer); stop(); };
      }
      return stream;
    };
    if (navigator.mediaDevices) {
      navigator.mediaDevices.getUserMedia = fake;
    } else {
      Object.defineProperty(Navigator.prototype, 'mediaDevices', {
        configurable: true,
        get: () => ({ getUserMedia: fake }),
      });
    }
  }, { image, error, noMediaDevices });
}

/** readyState of every track the fake camera handed out. */
export function trackStates(page) {
  return page.evaluate(() => (window.__cameraTracks || []).map((t) => t.readyState));
}
