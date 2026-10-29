import { describe, expect, it } from 'vitest';

import { createServerClock, msUntil, parseHttpDate, secondsUntil } from './clock';

// A fake device clock we can set and move by hand.
function fakeDeviceClock(start: number) {
  let ms = start;
  return {
    now: () => ms,
    advance: (by: number) => {
      ms += by;
    },
  };
}

const SERVER_HEADER = 'Thu, 29 Oct 2026 10:00:00 GMT';
const SERVER_MS = Date.UTC(2026, 9, 29, 10, 0, 0); // months count from 0: 9 = October

describe('parseHttpDate', () => {
  it('reads the IMF-fixdate format', () => {
    expect(parseHttpDate(SERVER_HEADER)).toBe(SERVER_MS);
  });

  it.each([
    '',
    'not a date',
    '2026-10-29T10:00:00Z', // ISO is not the HTTP format
    'Thu, 29 Oct 2026 10:00:00 CET', // must be GMT
    'Thu, 29 Foo 2026 10:00:00 GMT', // unknown month
    'Thu, 31 Feb 2026 10:00:00 GMT', // no such day
    'Thu, 29 Oct 2026 24:00:00 GMT',
  ])('refuses "%s"', (value) => {
    expect(parseHttpDate(value)).toBeNull();
  });
});

describe('createServerClock', () => {
  it('starts unsynced, with offset 0 and the device time', () => {
    const device = fakeDeviceClock(1_000);
    const clock = createServerClock(device.now);
    expect(clock.isSynced()).toBe(false);
    expect(clock.offsetMs()).toBe(0);
    expect(clock.now()).toBe(1_000);
  });

  it('learns the offset from a Date header and flips isSynced', () => {
    const device = fakeDeviceClock(SERVER_MS - 90_000); // phone clock is 90 s behind
    const clock = createServerClock(device.now);
    clock.observe(SERVER_HEADER);
    expect(clock.isSynced()).toBe(true);
    expect(clock.offsetMs()).toBe(90_000);
    expect(clock.now()).toBe(SERVER_MS);
  });

  it('keeps ticking with the device clock after observing', () => {
    const device = fakeDeviceClock(SERVER_MS + 30_000); // phone clock is 30 s ahead
    const clock = createServerClock(device.now);
    clock.observe(SERVER_HEADER);
    device.advance(5_000);
    expect(clock.now()).toBe(SERVER_MS + 5_000);
  });

  it('re-learns the offset when the device clock jumps', () => {
    const device = fakeDeviceClock(SERVER_MS);
    const clock = createServerClock(device.now);
    clock.observe(SERVER_HEADER);
    device.advance(3_600_000); // user moves the clock one hour forward
    clock.observe('Thu, 29 Oct 2026 10:00:01 GMT'); // next response: only 1 s really passed
    expect(clock.now()).toBe(SERVER_MS + 1_000);
  });

  it.each([null, undefined, '', 'garbage'])('ignores %s and keeps the old offset', (header) => {
    const device = fakeDeviceClock(SERVER_MS - 90_000);
    const clock = createServerClock(device.now);
    clock.observe(header);
    expect(clock.isSynced()).toBe(false);
    clock.observe(SERVER_HEADER);
    clock.observe(header);
    expect(clock.offsetMs()).toBe(90_000);
  });
});

describe('msUntil and secondsUntil', () => {
  const clock = { now: () => SERVER_MS };

  it('is positive before the instant', () => {
    expect(msUntil('2026-10-29T10:05:00Z', clock)).toBe(300_000);
    expect(secondsUntil('2026-10-29T10:05:00Z', clock)).toBe(300);
  });

  it('is negative after the instant; secondsUntil stops at 0', () => {
    expect(msUntil('2026-10-29T09:59:58Z', clock)).toBe(-2_000);
    expect(secondsUntil('2026-10-29T09:59:58Z', clock)).toBe(0);
  });

  it('rounds partial seconds up', () => {
    expect(secondsUntil('2026-10-29T10:00:00.001Z', clock)).toBe(1);
    expect(secondsUntil('2026-10-29T10:00:01.999Z', clock)).toBe(2);
    expect(secondsUntil('2026-10-29T10:00:00.000Z', clock)).toBe(0);
  });

  it('uses server time, not the device time', () => {
    const serverClock = createServerClock(() => SERVER_MS - 60_000); // phone 60 s behind
    serverClock.observe(SERVER_HEADER);
    expect(secondsUntil('2026-10-29T10:05:00Z', serverClock)).toBe(300);
  });

  it('throws on an unreadable instant', () => {
    expect(() => msUntil('soon', clock)).toThrow('Not a valid ISO instant: soon');
  });
});
