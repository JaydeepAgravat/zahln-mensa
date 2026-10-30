import { cents, initialPayIntent, nextAction } from '@mensa/domain';
import { describe, expect, it } from 'vitest';
import type { SavedIntent } from '../storage/intentStore';
import { initialStateFor, resumeTarget } from './resume';

const saved: SavedIntent = {
  owner: 'student',
  intent: { key: 'key-1', orderId: 'ord_test1', amountCents: cents(820) },
};
const NOW = 1_793_000_000_000;

describe('resumeTarget', () => {
  it('names the order of the owner’s saved intent', () => {
    expect(resumeTarget(saved, 'student')).toBe('ord_test1');
  });

  it('is null with nothing saved', () => {
    expect(resumeTarget(null, 'student')).toBeNull();
  });

  it('is null for another account: the intent stays for its owner', () => {
    expect(resumeTarget(saved, 'staff')).toBeNull();
  });
});

describe('initialStateFor', () => {
  it('starts fresh with nothing saved', () => {
    expect(initialStateFor('ord_test1', null, 'student', NOW)).toEqual(
      initialPayIntent('ord_test1'),
    );
  });

  it('continues the saved intent for the same order, in checking, with the same key', () => {
    const state = initialStateFor('ord_test1', saved, 'student', NOW);
    expect(state).toEqual({
      kind: 'checking',
      intent: saved.intent,
      attempt: 1,
      checkingSince: NOW,
      paymentId: null,
      payment: null,
      order: null,
    });
    // No payment id saved: the first thing it does is replay the same key.
    expect(nextAction(state)).toEqual({
      kind: 'replayAndPollOrder',
      intent: saved.intent,
      attempt: 1,
    });
  });

  it('polls the payment straight away when its id was saved', () => {
    const withId: SavedIntent = { ...saved, intent: { ...saved.intent, paymentId: 'pay_1' } };
    const state = initialStateFor('ord_test1', withId, 'student', NOW);
    expect(nextAction(state)).toEqual({ kind: 'pollPayment', paymentId: 'pay_1' });
  });

  it('starts fresh for another order', () => {
    expect(initialStateFor('ord_other', saved, 'student', NOW)).toEqual(
      initialPayIntent('ord_other'),
    );
  });

  it('starts fresh for another account on the same order', () => {
    expect(initialStateFor('ord_test1', saved, 'staff', NOW)).toEqual(
      initialPayIntent('ord_test1'),
    );
  });
});
