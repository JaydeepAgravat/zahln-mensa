import type { AttentionReason as ApiAttentionReason } from '@mensa/api';
import { attentionReason, type AttentionReason } from '@mensa/tokens';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  ATTENTION_FILTERS,
  ATTENTION_REFETCH_MS,
  ATTENTION_STALE_MS,
  shouldAnnounceCount,
} from './attention';

describe('attention list', () => {
  it('asks for one page of up to 200 flagged payments', () => {
    expect(ATTENTION_FILTERS).toEqual({ needsAttention: true, limit: 200 });
  });

  it('polls every 15 s and counts a read as fresh for 10 s', () => {
    expect(ATTENTION_REFETCH_MS).toBe(15_000);
    expect(ATTENTION_STALE_MS).toBeLessThan(ATTENTION_REFETCH_MS);
  });

  it('announces the count only when it changed', () => {
    expect(shouldAnnounceCount(null, 9)).toBe(false);
    expect(shouldAnnounceCount(9, 9)).toBe(false);
    expect(shouldAnnounceCount(9, 8)).toBe(true);
    expect(shouldAnnounceCount(0, 1)).toBe(true);
  });
});

describe('attention reason styles', () => {
  // Type-level: a new reason in the API spec fails the typecheck until @mensa/tokens maps it.
  it('cover exactly the reasons the API sends', () => {
    expectTypeOf<AttentionReason>().toEqualTypeOf<ApiAttentionReason>();
    expect(Object.keys(attentionReason).sort()).toEqual([
      'pending_too_long',
      'refund_failed',
      'refund_pending_too_long',
    ]);
  });
});
