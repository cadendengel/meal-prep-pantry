import { describe, it, expect } from 'vitest';
import { caloriesMismatch } from '../macroCheck.js';

describe('caloriesMismatch', () => {
  it('does not flag 150 kcal with 5 g protein, 27 g carbs and 3 g fat', () => {
    expect(caloriesMismatch({ calories: 150, protein: 5, carbs: 27, fat: 3 }))
      .toEqual({ expected: 155, differencePercent: 3, mismatch: false });
  });

  it('flags 300 kcal with 5 g protein, 27 g carbs and 3 g fat', () => {
    expect(caloriesMismatch({ calories: 300, protein: 5, carbs: 27, fat: 3 }))
      .toEqual({ expected: 155, differencePercent: 48, mismatch: true });
  });

  it('flags calories far below the macros', () => {
    expect(caloriesMismatch({ calories: 50, protein: 5, carbs: 27, fat: 3 }).mismatch).toBe(true);
  });

  it('does not flag when fat is missing', () => {
    expect(caloriesMismatch({ calories: 300, protein: 5, carbs: 27 }))
      .toEqual({ expected: null, differencePercent: null, mismatch: false });
    expect(caloriesMismatch({ calories: 300, protein: 5, carbs: 27, fat: null }).mismatch).toBe(false);
    expect(caloriesMismatch({ calories: 300, protein: 5, carbs: 27, fat: '' }).mismatch).toBe(false);
  });

  it('does not flag a value that is not finite', () => {
    expect(caloriesMismatch({ calories: Infinity, protein: 5, carbs: 27, fat: 3 }).mismatch).toBe(false);
    expect(caloriesMismatch({ calories: 'abc', protein: 5, carbs: 27, fat: 3 }).mismatch).toBe(false);
    expect(caloriesMismatch({ calories: 300, protein: NaN, carbs: 27, fat: 3 }).mismatch).toBe(false);
  });

  it('does not flag when calories and macros are all 0', () => {
    expect(caloriesMismatch({ calories: 0, protein: 0, carbs: 0, fat: 0 }).mismatch).toBe(false);
  });

  it('flags calories with no macros at all', () => {
    expect(caloriesMismatch({ calories: 100, protein: 0, carbs: 0, fat: 0 }).mismatch).toBe(true);
  });

  it('accepts numeric strings', () => {
    expect(caloriesMismatch({ calories: '300', protein: '5', carbs: '27', fat: '3' }).mismatch).toBe(true);
  });

  it('does not flag exactly 15% and flags just above it', () => {
    // expected 100 (25 g protein); 85 kcal is 15% below the larger value 100.
    expect(caloriesMismatch({ calories: 85, protein: 25, carbs: 0, fat: 0 }).mismatch).toBe(false);
    expect(caloriesMismatch({ calories: 84, protein: 25, carbs: 0, fat: 0 }).mismatch).toBe(true);
  });
});
