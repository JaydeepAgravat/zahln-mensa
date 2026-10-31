import { cents } from '@mensa/domain';
import { memoryKeyValue } from '@mensa/ui/storage';
import { describe, expect, it } from 'vitest';
import {
  mmkvRefundIntentStore,
  parseSavedRefundIntent,
  REFUND_INTENT_KEY,
  type SavedRefundIntent,
} from './intentStore';

const saved: SavedRefundIntent = {
  owner: 'cashier-campus-1',
  key: 'k-1',
  paymentId: 'pay_1',
  amountCents: cents(150),
  note: 'Wrong dish',
  createdAt: '2026-10-31T09:00:00.000Z',
};

describe('mmkvRefundIntentStore', () => {
  it('writes, reads back and clears one intent under refundIntent', () => {
    const storage = memoryKeyValue();
    const store = mmkvRefundIntentStore(storage);
    expect(store.read()).toBeNull();
    store.write(saved);
    expect(store.read()).toEqual(saved);
    expect(storage.getString(REFUND_INTENT_KEY)).toBeDefined();
    store.clear();
    expect(store.read()).toBeNull();
  });

  it('stores only the known fields', () => {
    const storage = memoryKeyValue();
    mmkvRefundIntentStore(storage).write({ ...saved, extra: 'x' } as SavedRefundIntent);
    expect(JSON.parse(storage.getString(REFUND_INTENT_KEY) ?? '{}')).not.toHaveProperty('extra');
  });

  it('keeps a missing reason as null', () => {
    const store = mmkvRefundIntentStore(memoryKeyValue());
    store.write({ ...saved, note: null });
    expect(store.read()?.note).toBeNull();
  });
});

describe('parseSavedRefundIntent', () => {
  const text = (value: unknown) => JSON.stringify(value);

  it('refuses nothing, broken JSON and non-objects', () => {
    expect(parseSavedRefundIntent(undefined)).toBeNull();
    expect(parseSavedRefundIntent('{')).toBeNull();
    expect(parseSavedRefundIntent('42')).toBeNull();
    expect(parseSavedRefundIntent('null')).toBeNull();
  });

  it.each([
    ['owner', ''],
    ['key', ''],
    ['paymentId', 42],
    ['createdAt', 'yesterday'],
    ['note', 7],
    ['note', 'x'.repeat(201)],
    ['amountCents', 0],
    ['amountCents', 1.5],
    ['amountCents', -100],
    ['amountCents', '150'],
  ])('refuses a bad %s (%j)', (field, value) => {
    expect(parseSavedRefundIntent(text({ ...saved, [field]: value }))).toBeNull();
  });

  it('accepts a reason of exactly 200 characters', () => {
    const note = 'x'.repeat(200);
    expect(parseSavedRefundIntent(text({ ...saved, note }))?.note).toBe(note);
  });
});
