import { describe, expect, it } from 'vitest';
import { HOME_PATH, returnPath } from './returnPath';

describe('returnPath', () => {
  it.each([
    ['/payments/pay_123', '/payments/pay_123'],
    ['/payments?q=mensa&status=pending', '/payments?q=mensa&status=pending'],
    ['/attention', '/attention'],
  ])('returns to our own page %s', (from, expected) => {
    expect(returnPath({ from })).toBe(expected);
  });

  it.each([
    ['no state', null],
    ['not an object', 'payments'],
    ['no from', { other: '/payments' }],
    ['from is not a string', { from: 42 }],
    ['a relative path', { from: 'payments' }],
    ['another site', { from: 'https://evil.example/' }],
    ['a protocol-relative URL', { from: '//evil.example/' }],
    ['a backslash trick', { from: '/\\evil.example' }],
    ['the login page itself', { from: '/login' }],
    ['the login page with a query', { from: '/login?next=1' }],
  ])('falls back to the totals for %s', (_, state) => {
    expect(returnPath(state)).toBe(HOME_PATH);
  });
});
