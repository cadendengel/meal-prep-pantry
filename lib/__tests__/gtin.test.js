import { describe, it, expect } from 'vitest';
import { hasValidCheckDigit, expandUpcE, normalizeGtin, lookupCode, sameBarcode } from '../gtin.js';

describe('hasValidCheckDigit', () => {
  it('accepts valid EAN-8, UPC-A, EAN-13 and GTIN-14 codes', () => {
    expect(hasValidCheckDigit('96385074')).toBe(true);
    expect(hasValidCheckDigit('036000291452')).toBe(true);
    expect(hasValidCheckDigit('0036000291452')).toBe(true);
    expect(hasValidCheckDigit('10036000291459')).toBe(true);
    expect(hasValidCheckDigit('9999999999994')).toBe(true);
    expect(hasValidCheckDigit('8888888888888')).toBe(true);
  });

  it('rejects a wrong check digit', () => {
    expect(hasValidCheckDigit('9999999999999')).toBe(false);
    expect(hasValidCheckDigit('036000291453')).toBe(false);
    expect(hasValidCheckDigit('9999999999993')).toBe(false);
  });

  it('rejects other lengths, non-digits and non-strings', () => {
    expect(hasValidCheckDigit('1234567890')).toBe(false);
    expect(hasValidCheckDigit('12a45678')).toBe(false);
    expect(hasValidCheckDigit('')).toBe(false);
    expect(hasValidCheckDigit(96385074)).toBe(false);
    expect(hasValidCheckDigit(null)).toBe(false);
    expect(hasValidCheckDigit(undefined)).toBe(false);
  });
});

describe('expandUpcE', () => {
  it('expands a UPC-E into its UPC-A', () => {
    expect(expandUpcE('04252614')).toBe('042100005264');
  });

  it('covers each last-digit rule', () => {
    expect(expandUpcE('01234530')).toBe('012300000450');
    expect(expandUpcE('01234540')).toBe('012340000050');
    expect(expandUpcE('01234570')).toBe('012345000070');
    expect(expandUpcE('11234500')).toBe('112000003450');
  });

  it('returns null for anything but 8 digits with number system 0 or 1', () => {
    expect(expandUpcE('24252614')).toBeNull();
    expect(expandUpcE('0425261')).toBeNull();
    expect(expandUpcE('0425261a')).toBeNull();
    expect(expandUpcE(4252614)).toBeNull();
    expect(expandUpcE(null)).toBeNull();
  });
});

describe('normalizeGtin', () => {
  it('pads UPC-A, EAN-13 and GTIN-14 forms of one product to the same GTIN-14', () => {
    expect(normalizeGtin('036000291452')).toBe('00036000291452');
    expect(normalizeGtin('0036000291452')).toBe('00036000291452');
    expect(normalizeGtin('00036000291452')).toBe('00036000291452');
  });

  it('pads an EAN-8', () => {
    expect(normalizeGtin('96385074')).toBe('00000096385074');
  });

  it('keeps a GTIN-14 as it is', () => {
    expect(normalizeGtin('10036000291459')).toBe('10036000291459');
  });

  it('trims surrounding whitespace', () => {
    expect(normalizeGtin('  036000291452 ')).toBe('00036000291452');
  });

  it('returns null for a wrong check digit', () => {
    expect(normalizeGtin('9999999999999')).toBeNull();
    expect(normalizeGtin('036000291453')).toBeNull();
  });

  it('returns null for non-codes', () => {
    expect(normalizeGtin(null)).toBeNull();
    expect(normalizeGtin(undefined)).toBeNull();
    expect(normalizeGtin('')).toBeNull();
    expect(normalizeGtin('12a45678')).toBeNull();
    expect(normalizeGtin(12345678)).toBeNull();
    expect(normalizeGtin('1234567890')).toBeNull();
  });
});

describe('lookupCode', () => {
  it('drops the leading 0 of a GTIN-14', () => {
    expect(lookupCode('00036000291452')).toBe('0036000291452');
  });

  it('keeps a GTIN-14 that does not start with 0', () => {
    expect(lookupCode('10036000291459')).toBe('10036000291459');
  });

  it('returns null for anything but 14 digits', () => {
    expect(lookupCode('0036000291452')).toBeNull();
    expect(lookupCode(null)).toBeNull();
  });
});

describe('sameBarcode', () => {
  it('matches different forms of one valid code', () => {
    expect(sameBarcode('036000291452', '0036000291452')).toBe(true);
    expect(sameBarcode('09999999999994', '9999999999994')).toBe(true);
  });

  it('does not match different valid codes', () => {
    expect(sameBarcode('036000291452', '9999999999994')).toBe(false);
  });

  it('falls back to trimmed string equality for codes that do not normalize', () => {
    expect(sameBarcode('123', '123')).toBe(true);
    expect(sameBarcode(' 123 ', '123')).toBe(true);
    expect(sameBarcode('9999999999999', '9999999999999')).toBe(true);
    expect(sameBarcode('123', '0123')).toBe(false);
  });

  it('never matches empty or missing values', () => {
    expect(sameBarcode('', '')).toBe(false);
    expect(sameBarcode('  ', '  ')).toBe(false);
    expect(sameBarcode(null, null)).toBe(false);
    expect(sameBarcode(undefined, '')).toBe(false);
  });
});
