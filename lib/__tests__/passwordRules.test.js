import { describe, it, expect } from 'vitest';
import { MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES } from '../passwordRules.js';

describe('password rules', () => {
  it('requires at least 6 characters', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(6);
  });

  it('allows at most the 72 bytes bcrypt reads', () => {
    expect(MAX_PASSWORD_BYTES).toBe(72);
  });
});
