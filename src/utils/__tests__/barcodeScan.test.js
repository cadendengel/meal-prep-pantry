import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Counts how often the ZXing module is evaluated, so the native path can
// prove it never loads it.
const zxing = {
  imports: 0,
  fail: false,
  results: [],
  readBarcodes: null,
  prepareZXingModule: null,
};

let decodeBarcodeFromImage;
let isNativeDetectorUsable;

/** ImageData-like pixels: Vitest runs in node, with no DOM. */
const pixels = () => ({ width: 10, height: 10, data: new Uint8ClampedArray(400) });

function stubDetector({ formats = ['ean_13', 'upc_a', 'upc_e'], found = [] } = {}) {
  const detect = vi.fn(async () => found);
  class BarcodeDetector {
    constructor(options) { this.options = options; BarcodeDetector.lastOptions = options; }
    static async getSupportedFormats() { return formats; }
    detect(source) { return detect(source); }
  }
  vi.stubGlobal('window', { BarcodeDetector });
  return { BarcodeDetector, detect };
}

beforeEach(async () => {
  // A fresh module and fresh mocks per test: each import counts.
  vi.resetModules();
  vi.doMock('zxing-wasm/reader', () => {
    zxing.imports += 1;
    if (zxing.fail) throw new Error('network down');
    return {
      prepareZXingModule: (...args) => zxing.prepareZXingModule(...args),
      readBarcodes: (...args) => zxing.readBarcodes(...args),
    };
  });
  vi.doMock('zxing-wasm/reader/zxing_reader.wasm?url', () => ({ default: '/assets/zxing_reader.wasm' }));
  ({ decodeBarcodeFromImage, isNativeDetectorUsable } = await import('../barcodeScan.js'));
  zxing.imports = 0;
  zxing.fail = false;
  zxing.results = [];
  zxing.readBarcodes = vi.fn(async () => zxing.results);
  zxing.prepareZXingModule = vi.fn(async () => ({}));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isNativeDetectorUsable', () => {
  it('is false without a window', async () => {
    expect(await isNativeDetectorUsable()).toBe(false);
  });

  it('is false when window has no BarcodeDetector', async () => {
    vi.stubGlobal('window', {});
    expect(await isNativeDetectorUsable()).toBe(false);
  });

  it('is true when the detector reads EAN-13 and UPC-A', async () => {
    stubDetector({ formats: ['qr_code', 'ean_13', 'upc_a'] });
    expect(await isNativeDetectorUsable()).toBe(true);
  });

  it('is false when the detector lacks UPC-A', async () => {
    stubDetector({ formats: ['qr_code', 'ean_13'] });
    expect(await isNativeDetectorUsable()).toBe(false);
  });
});

describe('decodeBarcodeFromImage', () => {
  it('prefers the native detector and never imports ZXing', async () => {
    const { BarcodeDetector, detect } = stubDetector({
      found: [{ rawValue: '9999999999994', format: 'ean_13' }],
    });
    const image = pixels();

    expect(await decodeBarcodeFromImage(image)).toEqual({ text: '9999999999994', format: 'ean_13' });
    expect(detect).toHaveBeenCalledWith(image);
    // Only the formats the detector supports are asked for.
    expect(BarcodeDetector.lastOptions).toEqual({ formats: ['ean_13', 'upc_a', 'upc_e'] });
    expect(zxing.imports).toBe(0);
  });

  it('expands a native UPC-E to its UPC-A', async () => {
    stubDetector({ found: [{ rawValue: '04252614', format: 'upc_e' }] });
    expect(await decodeBarcodeFromImage(pixels())).toEqual({ text: '042100005264', format: 'upc_e' });
  });

  it('returns null when the native detector finds nothing, without trying ZXing', async () => {
    stubDetector({ found: [] });
    expect(await decodeBarcodeFromImage(pixels())).toBeNull();
    expect(zxing.imports).toBe(0);
  });

  it('falls back to ZXing when the native detector throws', async () => {
    const { detect } = stubDetector();
    detect.mockRejectedValueOnce(new Error('detector broke'));
    zxing.results = [{ format: 'EAN13', text: '9999999999994' }];
    expect(await decodeBarcodeFromImage(pixels())).toEqual({ text: '9999999999994', format: 'ean_13' });
    expect(zxing.imports).toBe(1);
  });

  it('uses ZXing without a native detector, with the .wasm from this site', async () => {
    zxing.results = [{ format: 'EAN13', text: '9999999999994' }];
    const image = pixels();

    expect(await decodeBarcodeFromImage(image)).toEqual({ text: '9999999999994', format: 'ean_13' });
    expect(zxing.readBarcodes).toHaveBeenCalledWith(image, {
      formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'ITF14'],
      tryHarder: true,
      maxNumberOfSymbols: 1,
    });

    const { overrides } = zxing.prepareZXingModule.mock.calls[0][0];
    expect(overrides.locateFile('zxing_reader.wasm', 'https://fastly.jsdelivr.net/x/')).toBe('/assets/zxing_reader.wasm');
  });

  it('expands a ZXing UPC-E: 04252614 becomes 042100005264', async () => {
    // zxing-wasm 3.x returns a UPC-E already expanded, as 13 digits.
    zxing.results = [{ format: 'UPCE', text: '0042100005264' }];
    expect(await decodeBarcodeFromImage(pixels())).toEqual({ text: '042100005264', format: 'upc_e' });
    // The 8 printed digits, should a reader return those.
    zxing.results = [{ format: 'UPCE', text: '04252614' }];
    expect(await decodeBarcodeFromImage(pixels())).toEqual({ text: '042100005264', format: 'upc_e' });
  });

  it('reads the real ZXing UPC-E output of e2e/fixtures/barcode-upce.png as 042100005264', async () => {
    // The real reader, on the real photo: whatever shape it returns a UPC-E
    // in is what barcodeScan.js must accept.
    const real = await vi.importActual('zxing-wasm/reader');
    real.prepareZXingModule({
      overrides: { wasmBinary: readFileSync(new URL('../../../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', import.meta.url)).buffer },
    });
    const photo = new Uint8Array(readFileSync(new URL('../../../e2e/fixtures/barcode-upce.png', import.meta.url)));
    const options = { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'ITF14'], tryHarder: true, maxNumberOfSymbols: 1 };
    zxing.results = (await real.readBarcodes(photo, options)).map(({ format, text }) => ({ format, text }));
    expect(zxing.results).toHaveLength(1);

    expect(await decodeBarcodeFromImage(pixels())).toEqual({ text: '042100005264', format: 'upc_e' });
  });

  it('maps the other ZXing formats to BarcodeDetector names', async () => {
    zxing.results = [{ format: 'EAN8', text: '96385074' }];
    expect(await decodeBarcodeFromImage(pixels())).toEqual({ text: '96385074', format: 'ean_8' });
    zxing.results = [{ format: 'UPCA', text: '042100005264' }];
    expect(await decodeBarcodeFromImage(pixels())).toEqual({ text: '042100005264', format: 'upc_a' });
    zxing.results = [{ format: 'ITF14', text: '10012345678902' }];
    expect(await decodeBarcodeFromImage(pixels())).toEqual({ text: '10012345678902', format: 'itf' });
  });

  it('returns null for a wrong check digit or no result', async () => {
    zxing.results = [{ format: 'EAN13', text: '9999999999993' }];
    expect(await decodeBarcodeFromImage(pixels())).toBeNull();
    zxing.results = [];
    expect(await decodeBarcodeFromImage(pixels())).toBeNull();
  });

  it("rejects with code 'decoder-load' when ZXing cannot load, and retries next time", async () => {
    zxing.prepareZXingModule.mockRejectedValueOnce(new Error('wasm blocked'));
    await expect(decodeBarcodeFromImage(pixels())).rejects.toMatchObject({ code: 'decoder-load' });

    zxing.results = [{ format: 'EAN13', text: '9999999999994' }];
    expect(await decodeBarcodeFromImage(pixels())).toEqual({ text: '9999999999994', format: 'ean_13' });
  });

  it("rejects with code 'decoder-load' when the module import fails", async () => {
    zxing.fail = true;
    await expect(decodeBarcodeFromImage(pixels())).rejects.toMatchObject({ code: 'decoder-load' });
  });
});

describe('canUseCamera', () => {
  let canUseCamera;
  beforeEach(async () => {
    ({ canUseCamera } = await import('../barcodeScan.js'));
  });

  it('is true when navigator.mediaDevices.getUserMedia exists', () => {
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => {} } });
    expect(canUseCamera()).toBe(true);
  });

  it('is false without navigator.mediaDevices (an http page or an old browser)', () => {
    vi.stubGlobal('navigator', {});
    expect(canUseCamera()).toBe(false);
  });

  it('is false when getUserMedia is missing', () => {
    vi.stubGlobal('navigator', { mediaDevices: {} });
    expect(canUseCamera()).toBe(false);
  });

  it('is false without a navigator', () => {
    vi.stubGlobal('navigator', undefined);
    expect(canUseCamera()).toBe(false);
  });
});

describe('cameraErrorMessage', () => {
  let cameraErrorMessage;
  beforeEach(async () => {
    ({ cameraErrorMessage } = await import('../barcodeScan.js'));
  });

  const named = (name) => Object.assign(new Error('x'), { name });
  const DENIED = 'Camera access was denied. Use Scan a barcode photo, or type the number.';
  const NO_CAMERA = 'No camera found. Use Scan a barcode photo, or type the number.';

  it('says access was denied for NotAllowedError and SecurityError', () => {
    expect(cameraErrorMessage(named('NotAllowedError'))).toBe(DENIED);
    expect(cameraErrorMessage(named('SecurityError'))).toBe(DENIED);
  });

  it('says no camera was found for NotFoundError and OverconstrainedError', () => {
    expect(cameraErrorMessage(named('NotFoundError'))).toBe(NO_CAMERA);
    expect(cameraErrorMessage(named('OverconstrainedError'))).toBe(NO_CAMERA);
  });

  it('says the reader could not load for a decoder-load error', () => {
    expect(cameraErrorMessage(Object.assign(new Error('x'), { code: 'decoder-load' })))
      .toBe('The barcode reader could not load. Type the number instead.');
  });

  it('says the camera could not start for anything else', () => {
    const other = 'The camera could not start. Use Scan a barcode photo, or type the number.';
    expect(cameraErrorMessage(named('NotReadableError'))).toBe(other);
    expect(cameraErrorMessage(undefined)).toBe(other);
  });
});
