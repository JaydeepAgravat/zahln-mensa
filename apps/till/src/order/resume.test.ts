import { describe, expect, it } from 'vitest';
import type { SavedOrderIntent } from './intentStore';
import { REPLAY_MAX_AGE_MS, resumeDecision } from './resume';

const saved: SavedOrderIntent = {
  owner: 'cashier-campus-1',
  key: 'k1',
  items: [{ itemId: 'i_kaffee', quantity: 2 }],
  createdAt: '2026-10-31T10:00:00.000Z',
};
const created = Date.parse(saved.createdAt);

describe('resumeDecision', () => {
  it('nothing saved → none', () => {
    expect(resumeDecision(null, 'cashier-campus-1', created)).toEqual({ kind: 'none' });
  });

  it('another cashier’s intent → none (it stays for its owner)', () => {
    expect(resumeDecision(saved, 'cashier-campus-2', created)).toEqual({ kind: 'none' });
  });

  it('with an order id → show that order again, however old (the screen sees it expired)', () => {
    const withOrder = { ...saved, orderId: 'ord_1' };
    expect(resumeDecision(withOrder, 'cashier-campus-1', created + 60 * 60 * 1000)).toEqual({
      kind: 'showOrder',
      orderId: 'ord_1',
    });
  });

  it('without an order id (killed mid-POST) → replay the same key and items', () => {
    expect(resumeDecision(saved, 'cashier-campus-1', created + 1000)).toEqual({
      kind: 'replay',
      saved,
    });
  });

  it('replays up to exactly the order lifetime, drops anything older', () => {
    expect(resumeDecision(saved, 'cashier-campus-1', created + REPLAY_MAX_AGE_MS).kind).toBe(
      'replay',
    );
    expect(resumeDecision(saved, 'cashier-campus-1', created + REPLAY_MAX_AGE_MS + 1).kind).toBe(
      'drop',
    );
  });
});
