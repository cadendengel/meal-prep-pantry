import { describe, it, expect } from 'vitest';
import { getClientKey } from '../rateLimit.js';

describe('getClientKey', () => {
  it.each([
    ['the first x-forwarded-for address', { headers: { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' } }, '203.0.113.5'],
    ['a trimmed x-forwarded-for address', { headers: { 'x-forwarded-for': '  203.0.113.5  ' } }, '203.0.113.5'],
    ['the first entry of an array header', { headers: { 'x-forwarded-for': ['198.51.100.7', '10.0.0.1'] } }, '198.51.100.7'],
    ['the socket address without the header', { headers: {}, socket: { remoteAddress: '192.0.2.4' } }, '192.0.2.4'],
    ['unknown with an empty header and no socket', { headers: { 'x-forwarded-for': '' } }, 'unknown'],
  ])('returns %s', (_name, req, expected) => {
    expect(getClientKey(req)).toBe(expected);
  });
});
