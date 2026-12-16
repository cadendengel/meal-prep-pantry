/** Longest side, in pixels, of the image handed to OCR. */
export const OCR_MAX_SIDE = 2000;

/**
 * Scale a size down, keeping its aspect ratio, so that neither side exceeds
 * maxSide. A size that already fits is returned unchanged.
 *
 * @param {number} width - Width in pixels
 * @param {number} height - Height in pixels
 * @param {number} [maxSide] - Longest side allowed
 * @returns {{width: number, height: number}} The size to draw at
 */
export function fitWithin(width, height, maxSide = OCR_MAX_SIDE) {
  if (width <= maxSide && height <= maxSide) return { width, height };
  const scale = maxSide / Math.max(width, height);
  const scaled = (side) => Math.max(1, Math.round(side * scale));
  return { width: scaled(width), height: scaled(height) };
}
