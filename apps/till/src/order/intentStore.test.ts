import { memoryKeyValue } from '@mensa/ui/storage';
import { describe, expect, it } from 'vitest';
import {
  mmkvOrderIntentStore,
  ORDER_INTENT_KEY,
  parseSavedOrderIntent,
  type SavedOrderIntent,
} from './intentStore';

const saved: SavedOrderIntent = {
  owner: 'cashier-campus-1',
  key: '6f1c2b3a-0000-4000-8000-000000000001',
  items: [
    { itemId: 'i_kaffee', quantity: 2 },
    { itemId: 'i_suppe', quantity: 1 },
  ],
  createdAt: '2026-10-31T10:00:00.000Z',
};

describe('mmkvOrderIntentStore', () => {
  it('reads back exactly what was written', () => {
    const store = mmkvOrderIntentStore(memoryKeyValue());
    store.write(saved);
    expect(store.read()).toEqual(saved);
  });

  it('keeps the order id once the 201 arrived', () => {
    const store = mmkvOrderIntentStore(memoryKeyValue());
    store.write(saved);
    store.write({ ...saved, orderId: 'ord_1' });
    expect(store.read()).toEqual({ ...saved, orderId: 'ord_1' });
  });

  it('stores one JSON value under orderIntent, with only the known fields', () => {
    const storage = memoryKeyValue();
    const extra = { ...saved, items: [{ itemId: 'i_kaffee', quantity: 2, note: 'x' }] };
    mmkvOrderIntentStore(storage).write(extra);
    expect(JSON.parse(storage.getString(ORDER_INTENT_KEY) ?? '')).toEqual({
      ...saved,
      items: [{ itemId: 'i_kaffee', quantity: 2 }],
    });
  });

  it('reads null when nothing was written, and after clear', () => {
    const store = mmkvOrderIntentStore(memoryKeyValue());
    expect(store.read()).toBeNull();
    store.write(saved);
    store.clear();
    expect(store.read()).toBeNull();
  });

  it('survives a "restart": a new store on the same storage reads the old value', () => {
    const storage = memoryKeyValue();
    mmkvOrderIntentStore(storage).write(saved);
    expect(mmkvOrderIntentStore(storage).read()).toEqual(saved);
  });

  it('reads null for a corrupt value instead of throwing', () => {
    const store = mmkvOrderIntentStore(memoryKeyValue({ [ORDER_INTENT_KEY]: '{not json' }));
    expect(store.read()).toBeNull();
  });
});

describe('parseSavedOrderIntent', () => {
  const text = (value: unknown) => JSON.stringify(value);

  it('accepts a complete value, with and without an order id', () => {
    expect(parseSavedOrderIntent(text(saved))).toEqual(saved);
    expect(parseSavedOrderIntent(text({ ...saved, orderId: 'ord_1' }))).toEqual({
      ...saved,
      orderId: 'ord_1',
    });
  });

  it.each([
    ['nothing stored', undefined],
    ['broken JSON', '{"owner":'],
    ['JSON null', 'null'],
    ['no owner', text({ ...saved, owner: undefined })],
    ['an empty key', text({ ...saved, key: '' })],
    ['no items', text({ ...saved, items: [] })],
    ['items not a list', text({ ...saved, items: 'i_kaffee' })],
    ['an item without id', text({ ...saved, items: [{ quantity: 1 }] })],
    ['a quantity of 0', text({ ...saved, items: [{ itemId: 'i', quantity: 0 }] })],
    ['a fractional quantity', text({ ...saved, items: [{ itemId: 'i', quantity: 1.5 }] })],
    ['an unreadable createdAt', text({ ...saved, createdAt: 'yesterday' })],
    ['a numeric order id', text({ ...saved, orderId: 7 })],
  ])('reads null for %s', (_name, stored) => {
    expect(parseSavedOrderIntent(stored)).toBeNull();
  });
});
