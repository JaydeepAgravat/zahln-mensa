import { cents, type PersistedPayIntent } from '@mensa/domain';
import { memoryKeyValue } from '@mensa/ui/storage';
import { describe, expect, it } from 'vitest';
import { INTENT_KEY, memoryIntentStore, mmkvIntentStore, parseSavedIntent } from './intentStore';

const intent: PersistedPayIntent = {
  key: '6f1c2b3a-0000-4000-8000-000000000001',
  orderId: 'ord_test1',
  amountCents: cents(820),
};

describe('mmkvIntentStore', () => {
  it('reads back exactly what was written, with its owner', () => {
    const store = mmkvIntentStore(memoryKeyValue());
    store.write(intent, 'student');
    expect(store.read()).toEqual({ owner: 'student', intent });
  });

  it('keeps the payment id once it is known', () => {
    const store = mmkvIntentStore(memoryKeyValue());
    store.write({ ...intent, paymentId: 'pay_1' }, 'student');
    expect(store.read()?.intent.paymentId).toBe('pay_1');
  });

  it('stores one JSON value under payIntent', () => {
    const storage = memoryKeyValue();
    mmkvIntentStore(storage).write(intent, 'student');
    expect(JSON.parse(storage.getString(INTENT_KEY) ?? '')).toEqual({ owner: 'student', intent });
  });

  it('replaces the previous intent on write', () => {
    const store = mmkvIntentStore(memoryKeyValue());
    store.write(intent, 'student');
    store.write({ ...intent, key: 'k2', orderId: 'ord_test2' }, 'staff');
    expect(store.read()).toEqual({
      owner: 'staff',
      intent: { ...intent, key: 'k2', orderId: 'ord_test2' },
    });
  });

  it('reads null when nothing was written, and after clear', () => {
    const store = mmkvIntentStore(memoryKeyValue());
    expect(store.read()).toBeNull();
    store.write(intent, 'student');
    store.clear();
    expect(store.read()).toBeNull();
  });

  it('survives a "restart": a new store on the same storage reads the old value', () => {
    const storage = memoryKeyValue();
    mmkvIntentStore(storage).write(intent, 'student');
    expect(mmkvIntentStore(storage).read()).toEqual({ owner: 'student', intent });
  });

  it('reads null for a corrupt value instead of throwing', () => {
    const store = mmkvIntentStore(memoryKeyValue({ [INTENT_KEY]: '{not json' }));
    expect(store.read()).toBeNull();
  });
});

describe('parseSavedIntent', () => {
  const valid = { owner: 'student', intent: { key: 'k', orderId: 'ord_1', amountCents: 820 } };
  const text = (value: unknown) => JSON.stringify(value);

  it('accepts a complete value', () => {
    expect(parseSavedIntent(text(valid))).toEqual(valid);
  });

  it.each([
    ['nothing stored', undefined],
    ['broken JSON', '{"owner":'],
    ['JSON null', 'null'],
    ['a string', '"payIntent"'],
    ['no owner', text({ intent: valid.intent })],
    ['no intent', text({ owner: 'student' })],
    ['an empty key', text({ ...valid, intent: { ...valid.intent, key: '' } })],
    ['no order id', text({ ...valid, intent: { key: 'k', amountCents: 820 } })],
    ['amount as text', text({ ...valid, intent: { ...valid.intent, amountCents: '820' } })],
    ['a fractional amount', text({ ...valid, intent: { ...valid.intent, amountCents: 8.2 } })],
    ['a negative amount', text({ ...valid, intent: { ...valid.intent, amountCents: -1 } })],
    ['a numeric payment id', text({ ...valid, intent: { ...valid.intent, paymentId: 7 } })],
  ])('reads null for %s', (_name, stored) => {
    expect(parseSavedIntent(stored)).toBeNull();
  });

  it('drops fields it does not know', () => {
    const extra = { ...valid, intent: { ...valid.intent, note: 'x' }, other: 1 };
    expect(parseSavedIntent(text(extra))).toEqual(valid);
  });
});

describe('memoryIntentStore', () => {
  it('round-trips and clears', () => {
    const store = memoryIntentStore();
    store.write(intent, 'student');
    expect(store.read()).toEqual({ owner: 'student', intent });
    store.clear();
    expect(store.read()).toBeNull();
  });
});
