/**
 * Label sanity checks.
 */

const THRESHOLD = 0.15;

function toFiniteNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Compare stated calories with the 4/4/9 estimate from protein, carbs and fat.
 *
 * mismatch is true when |calories - expected| / max(calories, expected) is above
 * 0.15. It is false when any value is missing or not finite, or when both are 0.
 *
 * @param {{calories: *, protein: *, carbs: *, fat: *}} values
 * @returns {{expected: number|null, differencePercent: number|null, mismatch: boolean}}
 */
export function caloriesMismatch({ calories, protein, carbs, fat } = {}) {
  const values = [calories, protein, carbs, fat].map(toFiniteNumber);
  if (values.some((v) => v === null)) {
    return { expected: null, differencePercent: null, mismatch: false };
  }
  const [cal, p, c, f] = values;
  const expected = 4 * p + 4 * c + 9 * f;
  const larger = Math.max(cal, expected);
  if (larger <= 0) {
    return { expected, differencePercent: 0, mismatch: false };
  }
  const ratio = Math.abs(cal - expected) / larger;
  return { expected, differencePercent: Math.round(ratio * 100), mismatch: ratio > THRESHOLD };
}
