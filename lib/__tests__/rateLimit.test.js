import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const T = new Date('2026-01-01T00:00:00Z').getTime();
const WINDOW_MS = 15 * 60 * 1000;
const KEY = '203.0.113.5';
const OK = { limited: false, retryAfterSeconds: 0 };

let consumeAttempt;
let resetAttempts;
let getClientKey;
let getTrackedKeyCount;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(T);
  // A fresh module instance per test, so the attempts Map starts empty.
  vi.resetModules();
  ({ consumeAttempt, resetAttempts, getClientKey, getTrackedKeyCount } = await import('../rateLimit.js'));
});

afterEach(() => {
  vi.useRealTimers();
});

function consumeTimes(key, times) {
  return Array.from({ length: times }, () => consumeAttempt(key));
}

function consumeDistinct(prefix, count) {
  for (let i = 0; i < count; i += 1) consumeAttempt(`${prefix}-${i}`);
}

describe('consumeAttempt limit', () => {
  it('allows 10 attempts, then limits with the seconds left in the window', () => {
    expect(consumeTimes(KEY, 10)).toEqual(Array(10).fill(OK));
    expect(consumeAttempt(KEY)).toEqual({ limited: true, retryAfterSeconds: 900 });
    expect(consumeAttempt(KEY).limited).toBe(true);
  });

  it('rounds the seconds left up when over the limit', () => {
    consumeTimes(KEY, 10);
    vi.setSystemTime(T + 60500);

    expect(consumeAttempt(KEY)).toEqual({ limited: true, retryAfterSeconds: 840 });
  });
});

describe('window reset', () => {
  it('keeps the key limited until the last millisecond of the window', () => {
    consumeTimes(KEY, 11);
    vi.setSystemTime(T + WINDOW_MS - 1);

    expect(consumeAttempt(KEY)).toEqual({ limited: true, retryAfterSeconds: 1 });
  });

  it('starts a new window of 10 attempts exactly at resetAt', () => {
    consumeTimes(KEY, 11);
    vi.setSystemTime(T + WINDOW_MS);

    expect(consumeAttempt(KEY)).toEqual(OK);
    expect(consumeTimes(KEY, 9)).toEqual(Array(9).fill(OK));
    expect(consumeAttempt(KEY)).toEqual({ limited: true, retryAfterSeconds: 900 });
  });
});

describe('resetAttempts and independent keys', () => {
  it('does not count one key against another', () => {
    consumeTimes(KEY, 11);

    expect(consumeAttempt('198.51.100.7')).toEqual(OK);
    expect(consumeAttempt(`forgot:${KEY}`)).toEqual(OK);
  });

  it('gives a key 10 more attempts after resetAttempts', () => {
    consumeTimes(KEY, 10);
    resetAttempts(KEY);

    expect(consumeTimes(KEY, 10)).toEqual(Array(10).fill(OK));
  });

  it('clears only the key passed to resetAttempts', () => {
    consumeTimes(KEY, 11);
    consumeTimes('198.51.100.7', 11);
    resetAttempts(KEY);

    expect(consumeAttempt(KEY)).toEqual(OK);
    expect(consumeAttempt('198.51.100.7').limited).toBe(true);
  });

  it('ignores resetAttempts for an unknown key', () => {
    expect(() => resetAttempts('192.0.2.4')).not.toThrow();
  });
});

describe('pruning expired keys', () => {
  it('prunes every expired key once more than 5000 are tracked', () => {
    consumeDistinct('old', 5001);
    expect(getTrackedKeyCount()).toBe(5001);

    vi.setSystemTime(T + WINDOW_MS + 1);
    consumeAttempt('new');

    expect(getTrackedKeyCount()).toBe(1);
  });

  it('prunes only the expired keys and keeps the live ones', () => {
    consumeDistinct('old', 4000);
    vi.setSystemTime(T + 600000);
    consumeDistinct('live', 1001);

    vi.setSystemTime(T + WINDOW_MS);
    consumeAttempt('new');

    expect(getTrackedKeyCount()).toBe(1002);
  });

  it('does not prune at 5000 tracked keys', () => {
    consumeDistinct('old', 5000);

    vi.setSystemTime(T + WINDOW_MS + 1);
    consumeAttempt('new');

    expect(getTrackedKeyCount()).toBe(5001);
  });
});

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
