import { describe, it, expect } from 'vitest';
import { isSafeHttpUrl } from '../urlSafety.js';

describe('isSafeHttpUrl', () => {
  it('accepts http and https URLs with a host', () => {
    expect(isSafeHttpUrl('http://example.com')).toBe(true);
    expect(isSafeHttpUrl('https://example.com/a?b=c')).toBe(true);
    expect(isSafeHttpUrl('https://heb.com/p/1')).toBe(true);
    expect(isSafeHttpUrl('http://localhost:3000/x')).toBe(true);
  });

  it('rejects the schemes that parse but are not links', () => {
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,x')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeHttpUrl('vbscript:msgbox(1)')).toBe(false);
    expect(isSafeHttpUrl('file:///etc/passwd')).toBe(false);
  });

  it('rejects malformed input', () => {
    expect(isSafeHttpUrl('https:')).toBe(false);
    expect(isSafeHttpUrl('nonsense')).toBe(false);
    expect(isSafeHttpUrl('example.com')).toBe(false);
  });

  it('rejects empty and non-string input', () => {
    expect(isSafeHttpUrl('')).toBe(false);
    expect(isSafeHttpUrl(null)).toBe(false);
    expect(isSafeHttpUrl(undefined)).toBe(false);
    expect(isSafeHttpUrl(['https://example.com'])).toBe(false);
  });
});
