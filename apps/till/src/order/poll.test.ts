import { describe, expect, it } from 'vitest';
import {
  FAST_POLLS,
  keepNewest,
  markStatus,
  nextPollMs,
  orderPollMs,
  pollsSinceChange,
} from './poll';
import { sampleOrder } from './sampleOrder';

// random() is in [0, 1): 0 is the shortest wait, just under 1 the longest, 0.5 the middle.
const LOW = () => 0;
const MID = () => 0.5;
const HIGH = () => 0.999_999;

describe('nextPollMs', () => {
  it('2 s for the first reads after a change, then 5 s', () => {
    for (let n = 0; n < FAST_POLLS; n += 1) expect(nextPollMs(n, MID)).toBe(2000);
    expect(nextPollMs(FAST_POLLS, MID)).toBe(5000);
    expect(nextPollMs(100, MID)).toBe(5000);
  });

  it('± 20 % jitter: 1.6 to 2.4 s, then 4 to 6 s', () => {
    expect(nextPollMs(0, LOW)).toBe(1600);
    expect(nextPollMs(0, HIGH)).toBe(2400);
    expect(nextPollMs(FAST_POLLS, LOW)).toBe(4000);
    expect(nextPollMs(FAST_POLLS, HIGH)).toBe(6000);
  });

  it('whole milliseconds', () => {
    expect(Number.isInteger(nextPollMs(0, () => 0.123_456))).toBe(true);
  });
});

describe('orderPollMs', () => {
  it('polls while open or paying', () => {
    expect(orderPollMs('open', 0, MID)).toBe(2000);
    expect(orderPollMs('paying', 0, MID)).toBe(2000);
    expect(orderPollMs('paying', FAST_POLLS, MID)).toBe(5000);
  });

  it('stops once paid or expired: the screen keeps the final answer', () => {
    expect(orderPollMs('paid', 0, MID)).toBe(false);
    expect(orderPollMs('expired', 0, MID)).toBe(false);
  });

  it('keeps trying when there is no answer yet (the first read failed)', () => {
    expect(orderPollMs(undefined, 3, MID)).toBe(2000);
  });
});

describe('keepNewest', () => {
  const v = (status: typeof sampleOrder.status, version: number) => ({
    ...sampleOrder,
    status,
    version,
  });

  it('takes the first read', () => {
    const first = v('open', 1);
    expect(keepNewest(undefined, first)).toBe(first);
  });

  it('drops a LOWER version: the very same cached object stays', () => {
    const cached = v('paid', 3);
    expect(keepNewest(cached, v('paying', 2))).toBe(cached);
  });

  it('takes an EQUAL version (an order that expires keeps its version)', () => {
    expect(keepNewest(v('open', 1), v('expired', 1))).toMatchObject({ status: 'expired' });
  });

  it('takes a HIGHER version', () => {
    expect(keepNewest(v('open', 1), v('paying', 2))).toMatchObject({ status: 'paying' });
  });

  it('a read that changes nothing keeps the cached object (no re-render)', () => {
    const cached = v('open', 1);
    expect(keepNewest(cached, structuredClone(cached))).toBe(cached);
  });
});

describe('markStatus', () => {
  it('starts a new mark when the status changes, at the current read count', () => {
    const mark = { status: 'open' as const, at: 0 };
    expect(markStatus(mark, 'paying', 7)).toEqual({ status: 'paying', at: 7 });
  });

  it('keeps the same mark while the status stays (so the pace slows down)', () => {
    const mark = { status: 'open' as const, at: 0 };
    expect(markStatus(mark, 'open', 7)).toBe(mark);
  });

  it('a first answer after failed reads is a change too', () => {
    expect(markStatus({ status: undefined, at: 0 }, 'open', 3)).toEqual({ status: 'open', at: 3 });
  });
});

describe('pollsSinceChange', () => {
  it('counts the reads since the status of THIS query last changed', () => {
    const query = { state: { data: { status: 'open' }, dataUpdateCount: 1, errorUpdateCount: 0 } };
    expect(pollsSinceChange(query)).toBe(0);
    query.state.dataUpdateCount = 4;
    query.state.errorUpdateCount = 2;
    expect(pollsSinceChange(query)).toBe(5);
    query.state.data = { status: 'paying' };
    query.state.dataUpdateCount = 7;
    expect(pollsSinceChange(query)).toBe(0);
    query.state.dataUpdateCount = 8;
    expect(pollsSinceChange(query)).toBe(1);
  });

  it('keeps a separate count per query', () => {
    const a = { state: { data: { status: 'open' }, dataUpdateCount: 3, errorUpdateCount: 0 } };
    const b = { state: { data: { status: 'open' }, dataUpdateCount: 9, errorUpdateCount: 0 } };
    pollsSinceChange(a);
    expect(pollsSinceChange(b)).toBe(0);
    a.state.dataUpdateCount = 5;
    expect(pollsSinceChange(a)).toBe(2);
  });
});
