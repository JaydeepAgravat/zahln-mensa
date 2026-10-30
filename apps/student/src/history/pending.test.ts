import { cents } from '@mensa/domain';
import { describe, expect, it } from 'vitest';
import type { HistoryRow } from './pages';
import {
  FRESH_PENDING_MS,
  MAX_FRESH_POLLS,
  freshPollMs,
  isFreshPending,
  polledIds,
  splitPending,
} from './pending';

// Server time "now" in every test, and rows made some minutes before it.
const NOW = Date.parse('2026-10-30T12:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const row = (id: string, change: Partial<HistoryRow> = {}): HistoryRow => ({
  id,
  status: 'pending',
  amountCents: cents(820),
  createdAt: minutesAgo(1),
  version: 1,
  mensa: { name: 'Mensa am Campus' },
  needsAttention: false,
  ...change,
});

describe('isFreshPending', () => {
  it('is true for a payment made a minute ago that is still being checked', () => {
    expect(isFreshPending(row('a'), NOW)).toBe(true);
  });

  it('is false once the server flags it (needsAttention), however young', () => {
    expect(isFreshPending(row('a', { needsAttention: true }), NOW)).toBe(false);
  });

  it('is false for confirmed and declined payments', () => {
    expect(isFreshPending(row('a', { status: 'confirmed' }), NOW)).toBe(false);
    expect(isFreshPending(row('a', { status: 'declined' }), NOW)).toBe(false);
  });

  it('turns old at 30 minutes', () => {
    expect(FRESH_PENDING_MS).toBe(30 * 60_000);
    expect(isFreshPending(row('a', { createdAt: minutesAgo(29.9) }), NOW)).toBe(true);
    expect(isFreshPending(row('a', { createdAt: minutesAgo(30) }), NOW)).toBe(false);
    // The seeded payment pending since 28 Oct.
    expect(isFreshPending(row('a', { createdAt: '2026-10-28T09:00:00.000Z' }), NOW)).toBe(false);
  });

  it('counts a payment a few seconds "in the future" (clocks apart) as fresh', () => {
    expect(isFreshPending(row('a', { createdAt: minutesAgo(-0.1) }), NOW)).toBe(true);
  });

  it('is false for a createdAt that is not a date (age unknown: do not poll forever)', () => {
    expect(isFreshPending(row('a', { createdAt: 'yesterday' }), NOW)).toBe(false);
  });
});

describe('splitPending', () => {
  it('splits the pending rows into fresh and old, in list order, and skips final rows', () => {
    const rows = [
      row('new'),
      row('paid', { status: 'confirmed' }),
      row('flagged', { needsAttention: true }),
      row('also-new', { createdAt: minutesAgo(5) }),
      row('stuck', { createdAt: minutesAgo(60 * 50) }),
    ];
    const { fresh, old } = splitPending(rows, NOW);
    expect(fresh.map((r) => r.id)).toEqual(['new', 'also-new']);
    expect(old.map((r) => r.id)).toEqual(['flagged', 'stuck']);
  });

  it('is empty for no rows', () => {
    expect(splitPending([], NOW)).toEqual({ fresh: [], old: [] });
  });
});

describe('polledIds', () => {
  it('reads every fresh payment while there are few', () => {
    expect(polledIds([row('a'), row('b')])).toEqual(['a', 'b']);
  });

  it('reads only the newest five (the list is newest first)', () => {
    const many = Array.from({ length: 8 }, (_, index) => row(`p${index}`));
    expect(MAX_FRESH_POLLS).toBe(5);
    expect(polledIds(many)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
  });
});

describe('freshPollMs', () => {
  it('backs off 5 s, 10 s, then stays at 15 s while pending', () => {
    expect([0, 1, 2, 3, 10].map((polls) => freshPollMs('pending', polls))).toEqual([
      5_000, 10_000, 15_000, 15_000, 15_000,
    ]);
  });

  it('stops once the payment is confirmed or declined', () => {
    expect(freshPollMs('confirmed', 0)).toBe(false);
    expect(freshPollMs('declined', 4)).toBe(false);
  });

  it('keeps trying when no read has succeeded yet (offline)', () => {
    expect(freshPollMs(undefined, 0)).toBe(5_000);
    expect(freshPollMs(undefined, 7)).toBe(15_000);
  });

  it('treats a negative count as the first poll', () => {
    expect(freshPollMs('pending', -1)).toBe(5_000);
  });
});
