import { describe, expect, it } from 'vitest';
import { TODAY_REFETCH_MS, TODAY_STALE_MS, totalsQueryTiming } from './timing';

describe('totalsQueryTiming', () => {
  it('today: polls every minute and goes stale after 30 s', () => {
    expect(totalsQueryTiming('2026-10-31', '2026-10-31')).toEqual({
      staleTime: TODAY_STALE_MS,
      refetchInterval: TODAY_REFETCH_MS,
    });
    expect(TODAY_REFETCH_MS).toBe(60_000);
    expect(TODAY_STALE_MS).toBe(30_000);
  });

  it('a past day: fetched once, never polled', () => {
    expect(totalsQueryTiming('2026-10-30', '2026-10-31')).toEqual({
      staleTime: Infinity,
      refetchInterval: false,
    });
  });

  it('after midnight, the old today stops polling on its next render', () => {
    // The URL still says 31 Oct, but server time is now 1 Nov in Berlin.
    expect(totalsQueryTiming('2026-10-31', '2026-11-01').refetchInterval).toBe(false);
  });
});
