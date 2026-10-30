import { describe, expect, it } from 'vitest';
import { buildPayHref, parseOrderCode } from './orderCode';

describe('parseOrderCode', () => {
  it.each([
    ['the till payload', 'zahln://pay?order=ord_a9b64eefc8baa1c5', 'ord_a9b64eefc8baa1c5'],
    ['the bare id', 'ord_a9b64eefc8baa1c5', 'ord_a9b64eefc8baa1c5'],
    ['whitespace around it', '  zahln://pay?order=ord_abc123\n', 'ord_abc123'],
    ['a typed id with spaces around it', ' ord_test123 ', 'ord_test123'],
    ['scheme and host in capitals', 'ZAHLN://PAY?order=ord_abc123', 'ord_abc123'],
    ['extra query parameters', 'zahln://pay?till=t1&order=ord_abc123&x=y', 'ord_abc123'],
    ['a slash after the host', 'zahln://pay/?order=ord_abc123', 'ord_abc123'],
    ['a fragment at the end', 'zahln://pay?order=ord_abc123#top', 'ord_abc123'],
    ['an escaped underscore', 'zahln://pay?order=ord%5Fabc123', 'ord_abc123'],
    ['the first of two order params', 'zahln://pay?order=ord_one&order=ord_two', 'ord_one'],
  ])('accepts %s', (_, input, expected) => {
    expect(parseOrderCode(input)).toBe(expected);
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['another scheme', 'https://pay?order=ord_abc123'],
    ['a web link with the payload in the query', 'https://evil.example/?x=zahln://pay?order=ord_a'],
    ['another host', 'zahln://refund?order=ord_abc123'],
    ['order missing', 'zahln://pay?till=t1'],
    ['order empty', 'zahln://pay?order='],
    ['no query at all', 'zahln://pay'],
    ['an id with a space', 'ord_abc 123'],
    ['an id with a space in the link', 'zahln://pay?order=ord_abc%20123'],
    ['an id without the ord_ prefix', 'pay_abc123'],
    ['only the prefix', 'ord_'],
    ['an id with a slash', 'ord_abc/../x'],
    ['an id that is far too long', `ord_${'a'.repeat(61)}`],
    ['a broken escape', 'zahln://pay?order=ord_%zz'],
    ['an order param with a different case', 'zahln://pay?ORDER=ord_abc123'],
  ])('rejects %s', (_, input) => {
    expect(parseOrderCode(input)).toBeNull();
  });
});

describe('buildPayHref', () => {
  it('builds the pay route with the order as a query parameter', () => {
    expect(buildPayHref('ord_a9b64eefc8baa1c5')).toBe('/pay?order=ord_a9b64eefc8baa1c5');
  });

  it('escapes characters that would break the link', () => {
    expect(buildPayHref('a&b c')).toBe('/pay?order=a%26b%20c');
  });

  it('round-trips: the deep link of a built href parses back to the same id', () => {
    const id = 'ord_deeplink1';
    expect(parseOrderCode(`zahln:/${buildPayHref(id)}`)).toBe(id);
  });
});
