import { describe, it, expect } from 'vitest';
import { fitWithin, OCR_MAX_SIDE } from '../imageSize.js';

describe('fitWithin', () => {
  it('limits the longest side to 2000 px by default', () => {
    expect(OCR_MAX_SIDE).toBe(2000);
  });

  it('scales a large landscape photo down', () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 2000, height: 1500 });
  });

  it('scales a large portrait photo down', () => {
    expect(fitWithin(3024, 4032)).toEqual({ width: 1500, height: 2000 });
  });

  it('never scales a small image up', () => {
    expect(fitWithin(1200, 800)).toEqual({ width: 1200, height: 800 });
  });

  it('leaves a size exactly at the limit alone', () => {
    expect(fitWithin(2000, 2000)).toEqual({ width: 2000, height: 2000 });
  });

  it('never rounds a side down to 0', () => {
    expect(fitWithin(10000, 1)).toEqual({ width: 2000, height: 1 });
  });
});
