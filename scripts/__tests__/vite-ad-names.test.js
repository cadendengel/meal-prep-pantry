import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { describe, it, expect } from 'vitest';
import { isAdName } from '../vite-ad-names.js';

const CONFIG = fileURLToPath(new URL('../../vite.config.js', import.meta.url));
const BUILD_TIMEOUT_MS = 60_000;

/** Build with the repo's vite.config.js in memory, so dist/ is left alone. */
const buildInMemory = (output = {}) => build({
  configFile: CONFIG,
  logLevel: 'silent',
  build: { write: false, rolldownOptions: { output } },
});

describe('isAdName', () => {
  it.each([
    'index-AD-K5pe4.css',
    'assets/index-AD-K5pe4.css',
    'ads.js',
    'my_ad.js',
    'ads/index.js',
    'assets/vendor.ad.mjs',
  ])('refuses %s', (fileName) => {
    expect(isAdName(fileName)).toBe(true);
  });

  it.each([
    'index-0fe2b9a5.css',
    'reader-4b8d974b.js',
    'upload-ad12cd34.js',
    'loads.css',
    'assets/zxing_reader-AD-K5pe4.wasm',
    'ad.svg',
  ])('accepts %s', (fileName) => {
    expect(isAdName(fileName)).toBe(false);
  });
});

describe('the build with vite.config.js', () => {
  it('gives built files a hex-only random part', async () => {
    const { output } = await buildInMemory();
    const built = output.map((file) => file.fileName).filter((name) => name.startsWith('assets/'));

    expect(built.some((name) => name.endsWith('.js'))).toBe(true);
    expect(built.some((name) => name.endsWith('.css'))).toBe(true);
    for (const name of built) {
      expect(name).toMatch(/-[0-9a-f]{8}\.\w+$/);
    }
  }, BUILD_TIMEOUT_MS);

  it('fails on a refused script name and names the file', async () => {
    await expect(buildInMemory({ entryFileNames: 'assets/index-AD-K5pe4.js' }))
      .rejects.toThrow('assets/index-AD-K5pe4.js');
  }, BUILD_TIMEOUT_MS);

  it('fails on a refused stylesheet name and names the file', async () => {
    await expect(buildInMemory({ assetFileNames: 'assets/index-AD-K5pe4[extname]' }))
      .rejects.toThrow('assets/index-AD-K5pe4.css');
  }, BUILD_TIMEOUT_MS);

  it('names every refused file', async () => {
    const error = await buildInMemory({
      entryFileNames: 'assets/ads.js',
      assetFileNames: 'assets/my_ad[extname]',
    }).catch((e) => e);

    expect(error.message).toContain('assets/ads.js');
    expect(error.message).toContain('assets/my_ad.css');
  }, BUILD_TIMEOUT_MS);
});
