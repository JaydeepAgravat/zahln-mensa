import { describe, expect, it } from 'vitest';

import { isStale, mergeNewest } from './version';

interface Order {
  id: string;
  status: 'open' | 'paying' | 'paid' | 'expired';
  version: number;
}

const order = (status: Order['status'], version: number): Order => ({ id: 'o1', status, version });

describe('mergeNewest', () => {
  it('takes the incoming read when nothing is stored yet', () => {
    const incoming = order('open', 1);
    expect(mergeNewest(undefined, incoming)).toBe(incoming);
  });

  it('takes a newer version', () => {
    const incoming = order('paid', 3);
    expect(mergeNewest(order('paying', 2), incoming)).toBe(incoming);
  });

  it('takes an equal version, because an expired order keeps its version', () => {
    const current = order('open', 1);
    const incoming = order('expired', 1);
    const merged = mergeNewest(current, incoming);
    expect(merged).toBe(incoming);
    expect(merged.status).toBe('expired');
  });

  it('ignores an older version and returns the same object it already had', () => {
    const current = order('paid', 3);
    const merged = mergeNewest(current, order('paying', 2));
    expect(merged).toBe(current); // same reference, not just equal content
    expect(merged.status).toBe('paid');
  });
});

describe('isStale', () => {
  it('is false when nothing is stored yet', () => {
    expect(isStale(undefined, order('open', 1))).toBe(false);
  });

  it('is false for a newer or equal version', () => {
    expect(isStale(order('open', 1), order('paying', 2))).toBe(false);
    expect(isStale(order('open', 1), order('expired', 1))).toBe(false);
  });

  it('is true for an older version', () => {
    expect(isStale(order('paid', 3), order('paying', 2))).toBe(true);
  });
});
