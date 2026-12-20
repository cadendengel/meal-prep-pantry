// Barcode (GTIN) helpers shared by the API and the front end. Keep this file
// free of imports, so that Vite can bundle it.
//
// One form for every barcode: the GTIN-14, 14 digits zero-padded on the left.
// EAN-8, UPC-A (12), EAN-13 and GTIN-14 all fit into it.

const GTIN_LENGTHS = new Set([8, 12, 13, 14]);

/**
 * Check the GS1 mod-10 check digit of an 8, 12, 13 or 14 digit code.
 *
 * @param {string} digits - Digits only, check digit last
 * @returns {boolean} True when the last digit is the right check digit
 */
export function hasValidCheckDigit(digits) {
  if (typeof digits !== 'string' || !/^\d+$/.test(digits) || !GTIN_LENGTHS.has(digits.length)) {
    return false;
  }

  // From the digit left of the check digit, moving left: weights 3, 1, 3, 1...
  let sum = 0;
  for (let i = digits.length - 2, weight = 3; i >= 0; i -= 1, weight = 4 - weight) {
    sum += Number(digits[i]) * weight;
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(digits[digits.length - 1]);
}

/**
 * Expand an 8-digit UPC-E (number system 0 or 1) into its 12-digit UPC-A.
 * The check digit is carried over, not validated: run hasValidCheckDigit on
 * the result.
 *
 * @param {string} digits - 8-digit UPC-E
 * @returns {string | null} 12-digit UPC-A, or null
 */
export function expandUpcE(digits) {
  if (typeof digits !== 'string' || !/^[01]\d{7}$/.test(digits)) return null;

  const [ns, d1, d2, d3, d4, d5, d6, c] = digits;
  let body;
  if (d6 === '0' || d6 === '1' || d6 === '2') body = `${d1}${d2}${d6}0000${d3}${d4}${d5}`;
  else if (d6 === '3') body = `${d1}${d2}${d3}00000${d4}${d5}`;
  else if (d6 === '4') body = `${d1}${d2}${d3}${d4}00000${d5}`;
  else body = `${d1}${d2}${d3}${d4}${d5}0000${d6}`;
  return `${ns}${body}${c}`;
}

/**
 * Turn a valid EAN-8, UPC-A, EAN-13 or GTIN-14 into its GTIN-14.
 * An 8-digit code is read as EAN-8, not UPC-E.
 *
 * @param {unknown} value - Candidate barcode
 * @returns {string | null} 14 digits, or null when not a valid code
 */
export function normalizeGtin(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!hasValidCheckDigit(trimmed)) return null;
  return trimmed.padStart(14, '0');
}

/**
 * The code to ask Open Food Facts for: the 13-digit EAN when the GTIN-14
 * starts with 0, else the 14 digits.
 *
 * @param {string} gtin14 - A GTIN-14
 * @returns {string | null} Lookup code, or null when not 14 digits
 */
export function lookupCode(gtin14) {
  if (typeof gtin14 !== 'string' || !/^\d{14}$/.test(gtin14)) return null;
  return gtin14.startsWith('0') ? gtin14.slice(1) : gtin14;
}

/**
 * Report whether two barcodes name the same product. Valid codes compare as
 * GTIN-14s; anything else (old records may hold '123' or junk) compares as
 * trimmed strings, which must be equal and not empty.
 *
 * @param {unknown} a - First barcode
 * @param {unknown} b - Second barcode
 * @returns {boolean} True when they match
 */
export function sameBarcode(a, b) {
  const gtinA = normalizeGtin(a);
  const gtinB = normalizeGtin(b);
  if (gtinA !== null && gtinB !== null) return gtinA === gtinB;

  const textA = typeof a === 'string' ? a.trim() : '';
  const textB = typeof b === 'string' ? b.trim() : '';
  return textA !== '' && textA === textB;
}
