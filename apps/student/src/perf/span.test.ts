import { describe, expect, it } from 'vitest';
import { idOf, isWaitingFor, spanBetween, type TimedMark } from './span';

/** A mark at `startTime` ms, for order `id` when given. */
function at(name: string, startTime: number, id?: string): TimedMark {
  return id === undefined ? { name, startTime } : { name, startTime, detail: { id } };
}

describe('spanBetween', () => {
  it('measures from the start mark to the end mark', () => {
    expect(spanBetween([at('a', 100), at('b', 350)], 'a', 'b')).toEqual({ start: 100, end: 350 });
  });

  it('skips, without throwing, when the start or the end is missing', () => {
    // A deep link to the pay screen: a review, but no scan before it.
    expect(spanBetween([at('pay:review', 50, 'ord_1')], 'scan:code', 'pay:review', 'ord_1')).toBe(
      null,
    );
    expect(spanBetween([at('scan:code', 50, 'ord_1')], 'scan:code', 'pay:review', 'ord_1')).toBe(
      null,
    );
    expect(spanBetween([], 'a', 'b')).toBe(null);
  });

  it('pairs by time, not by the order the entries were added in (native marks come late)', () => {
    // nativeLaunchStart reaches JS after app:ready was marked, but happened long before.
    const entries = [at('app:ready', 900), at('nativeLaunchStart', 10)];
    expect(spanBetween(entries, 'nativeLaunchStart', 'app:ready')).toEqual({ start: 10, end: 900 });
  });

  it('ignores the marks of another order', () => {
    // Scanned ord_1, left; then a deep link opened ord_2.
    const entries = [at('scan:code', 10, 'ord_1'), at('pay:review', 400, 'ord_2')];
    expect(spanBetween(entries, 'scan:code', 'pay:review', 'ord_2')).toBe(null);
  });

  it('never reuses a start that an earlier end already used', () => {
    // One scan, then the same order reviewed twice (opened again by a deep link).
    const entries = [
      at('scan:code', 10, 'ord_1'),
      at('pay:review', 300, 'ord_1'),
      at('pay:review', 5000, 'ord_1'),
    ];
    expect(spanBetween(entries, 'scan:code', 'pay:review', 'ord_1')).toBe(null);
  });

  it('takes the newest end and the start right before it', () => {
    // Paid ord_1 twice in a row (two confirms, two results): the second pair counts.
    const entries = [
      at('pay:confirm', 100, 'ord_1'),
      at('pay:result', 900, 'ord_1'),
      at('pay:confirm', 2000, 'ord_1'),
      at('pay:result', 2600, 'ord_1'),
    ];
    expect(spanBetween(entries, 'pay:confirm', 'pay:result', 'ord_1')).toEqual({
      start: 2000,
      end: 2600,
    });
  });

  it('does not reorder the list it was given', () => {
    const entries = [at('b', 300), at('a', 100)];
    spanBetween(entries, 'a', 'b');
    expect(entries.map((e) => e.name)).toEqual(['b', 'a']);
  });
});

describe('isWaitingFor', () => {
  it('is true after a start, false once its end is marked', () => {
    const confirmed = [at('pay:confirm', 100, 'ord_1')];
    expect(isWaitingFor(confirmed, 'pay:confirm', 'pay:result', 'ord_1')).toBe(true);
    const done = [...confirmed, at('pay:result', 700, 'ord_1')];
    expect(isWaitingFor(done, 'pay:confirm', 'pay:result', 'ord_1')).toBe(false);
  });

  it('is false with no start: a pay screen that opened on an order already paid', () => {
    expect(isWaitingFor([], 'pay:confirm', 'pay:result', 'ord_1')).toBe(false);
    expect(
      isWaitingFor([at('pay:confirm', 100, 'ord_2')], 'pay:confirm', 'pay:result', 'ord_1'),
    ).toBe(false);
  });
});

describe('idOf', () => {
  it('reads the order id from the detail, and nothing else', () => {
    expect(idOf(at('scan:code', 1, 'ord_1'))).toBe('ord_1');
    expect(idOf(at('app:ready', 1))).toBe(undefined);
    expect(idOf({ name: 'x', startTime: 1, detail: { id: 7 } })).toBe(undefined);
    expect(idOf({ name: 'x', startTime: 1, detail: 'ord_1' })).toBe(undefined);
  });
});
