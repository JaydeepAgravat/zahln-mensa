import { cents } from '@mensa/domain';
import { describe, expect, it } from 'vitest';
import { bannerFor, unfinishedIntent } from './banner';
import type { HistoryRow } from './pages';

const row = (id: string, status: HistoryRow['status'] = 'pending'): HistoryRow => ({
  id,
  status,
  amountCents: cents(820),
  createdAt: '2026-10-30T11:59:00.000Z',
  version: 1,
  mensa: { name: 'Mensa am Campus' },
  needsAttention: false,
});

describe('bannerFor', () => {
  it('shows nothing when nothing is pending and no payment is unfinished', () => {
    expect(bannerFor([], [], null)).toEqual({ kind: 'none' });
  });

  it("shows the student's own payment first, over fresh and old rows", () => {
    expect(bannerFor([row('a')], [row('z')], { paymentId: 'b' })).toEqual({
      kind: 'yourPayment',
      count: 2,
    });
  });

  it("does not count the student's payment twice when it is a fresh row", () => {
    expect(bannerFor([row('a')], [], { paymentId: 'a' })).toEqual({
      kind: 'yourPayment',
      count: 1,
    });
  });

  it("counts the student's payment when its id is unknown (lost answer)", () => {
    expect(bannerFor([], [], {})).toEqual({ kind: 'yourPayment', count: 1 });
  });

  it('shows the fresh rows over the old ones', () => {
    expect(bannerFor([row('a'), row('b')], [row('z')], null)).toEqual({
      kind: 'freshPending',
      count: 2,
    });
  });

  it('shows the old rows only when nothing else applies', () => {
    expect(bannerFor([], [row('z')], null)).toEqual({ kind: 'oldPending', count: 1 });
  });
});

describe('unfinishedIntent', () => {
  it('is null without a saved intent', () => {
    expect(unfinishedIntent([row('a')], null)).toBeNull();
  });

  it('drops the intent when the list shows its payment as final', () => {
    expect(unfinishedIntent([row('a', 'confirmed')], { paymentId: 'a' })).toBeNull();
    expect(unfinishedIntent([row('a', 'declined')], { paymentId: 'a' })).toBeNull();
  });

  it('keeps it while its payment is pending, not loaded, or unknown', () => {
    expect(unfinishedIntent([row('a')], { paymentId: 'a' })).toEqual({ paymentId: 'a' });
    expect(unfinishedIntent([row('a')], { paymentId: 'b' })).toEqual({ paymentId: 'b' });
    expect(unfinishedIntent([row('a', 'confirmed')], {})).toEqual({});
  });
});
