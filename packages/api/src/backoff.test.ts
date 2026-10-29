import { afterEach, describe, expect, it, vi } from 'vitest';
import { backoffMs, pollDelayMs, sleep } from './backoff';

// random() returns [0, 1); 0.999... stands for "as high as it gets".
const HIGHEST = 0.999_999;

describe('backoffMs', () => {
  it.each([
    [1, 499],
    [2, 999],
    [3, 1999],
    [4, 3999],
    [5, 7999],
    [6, 7999],
    [20, 7999],
  ])('attempt %i waits at most %i ms (doubling from 500, capped at 8000)', (attempt, max) => {
    expect(backoffMs(attempt, { random: () => HIGHEST })).toBe(max);
  });

  it('can wait 0 ms: the whole range is random (full jitter)', () => {
    expect(backoffMs(4, { random: () => 0 })).toBe(0);
  });

  it('scales with random: half of the ceiling for random 0.5', () => {
    expect(backoffMs(3, { random: () => 0.5 })).toBe(1000);
  });

  it('accepts its own base and cap', () => {
    expect(backoffMs(3, { baseMs: 100, capMs: 300, random: () => HIGHEST })).toBe(299);
  });

  it('always returns whole milliseconds', () => {
    expect(Number.isInteger(backoffMs(2, { random: () => 0.123_456 }))).toBe(true);
  });
});

describe('pollDelayMs', () => {
  it.each([
    [1, 500, 999],
    [2, 1000, 1999],
    [3, 2000, 3999],
    [4, 2500, 4999],
    [10, 2500, 4999],
  ])('poll %i waits between %i and %i ms (1 s, 2 s, 4 s, then 5 s)', (attempt, min, max) => {
    expect(pollDelayMs(attempt, () => 0)).toBe(min);
    expect(pollDelayMs(attempt, () => HIGHEST)).toBe(max);
  });
});

describe('sleep', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves after the given time', async () => {
    vi.useFakeTimers();
    let done = false;
    const waiting = sleep(1000).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await waiting;
    expect(done).toBe(true);
  });

  it('resolves early and clears its timer when the signal aborts', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const waiting = sleep(60_000, controller.signal);
    controller.abort();
    await waiting;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves at once for a signal that is already aborted', async () => {
    vi.useFakeTimers();
    await sleep(60_000, AbortSignal.abort());
    expect(vi.getTimerCount()).toBe(0);
  });
});
