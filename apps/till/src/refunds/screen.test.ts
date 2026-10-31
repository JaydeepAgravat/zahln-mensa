import { toPaymentDetail, type PaymentDetail } from '@mensa/api';
import { cents } from '@mensa/domain';
import { describe, expect, it } from 'vitest';
import { detail, refund } from './fixtures.test-util';
import type { SavedRefundIntent } from './intentStore';
import {
  initialScreen,
  refundScreenReducer,
  resumePaymentId,
  sendKey,
  shouldClearSaved,
  type RefundScreen,
  type ScreenEvent,
} from './screen';

const OWNER = 'cashier-campus-1';

const saved: SavedRefundIntent = {
  owner: OWNER,
  key: 'saved-key',
  paymentId: 'pay_1',
  amountCents: cents(150),
  note: 'Wrong dish',
  createdAt: '2026-10-31T09:00:00.000Z',
};

const read = (d: PaymentDetail, disk: SavedRefundIntent | null = null): ScreenEvent => ({
  type: 'DETAIL',
  detail: d,
  read: toPaymentDetail(d),
  saved: disk,
  owner: OWNER,
});

const play = (screen: RefundScreen, ...events: ScreenEvent[]) =>
  events.reduce(refundScreenReducer, screen);

describe('starting the screen', () => {
  it('waits for the first read', () => {
    expect(initialScreen.started).toBe(false);
    expect(initialScreen.flow.kind).toBe('idle');
  });

  it('nothing saved: opens the form', () => {
    const screen = play(initialScreen, read(detail()));
    expect(screen.started).toBe(true);
    expect(screen.flow.kind).toBe('entering');
  });

  it("someone else's intent, or one for another payment, is not resumed here", () => {
    expect(
      play(initialScreen, read(detail(), { ...saved, owner: 'cashier-campus-2' })).flow.kind,
    ).toBe('entering');
    expect(play(initialScreen, read(detail(), { ...saved, paymentId: 'pay_9' })).flow.kind).toBe(
      'entering',
    );
  });

  it('a saved intent that still fits: requesting with the SAVED key, attempt 2, outcome unknown', () => {
    const screen = play(initialScreen, read(detail(), saved));
    expect(screen.flow).toMatchObject({
      kind: 'requesting',
      intent: { key: 'saved-key', paymentId: 'pay_1', amountCents: 150, note: 'Wrong dish' },
      attempt: 2,
      outcomeUnknown: true,
    });
    expect(sendKey(screen.flow)).toBe('saved-key#2');
  });

  it('the earlier refund landed and took the rest: follows it, sends nothing', () => {
    const ours = refund({ id: 'ref_9', amountCents: 600, createdAt: '2026-10-31T09:00:00.300Z' });
    const full = { ...saved, amountCents: cents(600) };
    const landed = detail({
      refundableAmountCents: 0,
      pendingRefundAmountCents: 600,
      refunds: [ours],
      version: 3,
    });
    const screen = play(initialScreen, read(landed, full));
    expect(screen.flow.kind).toBe('idle');
    expect(sendKey(screen.flow)).toBeNull();
    expect(screen.earlier).toEqual({ saved: full, refundId: 'ref_9' });

    // Still pending: nothing changes. Completed: the form (or its block) and a notice.
    expect(play(screen, read(landed, full))).toBe(screen);
    const done = detail({
      refundableAmountCents: 0,
      refundedAmountCents: 600,
      refunds: [{ ...ours, status: 'completed' }],
      version: 4,
    });
    const after = play(screen, read(done, full));
    expect(after.earlier).toBeNull();
    expect(after.flow.kind).toBe('entering');
    expect(after.notice).toEqual({ key: 'saved-key', amountCents: 600, outcome: 'completed' });
  });

  it('the earlier refund already finished before the restart: a notice at once', () => {
    const failedOne = refund({ amountCents: 600, status: 'failed', createdAt: saved.createdAt });
    const screen = play(
      initialScreen,
      read(detail({ refundableAmountCents: 0, refunds: [failedOne] }), {
        ...saved,
        amountCents: cents(600),
      }),
    );
    expect(screen.notice?.outcome).toBe('failed');
    expect(screen.flow.kind).toBe('entering');
  });

  it('too much for the payment now and no refund of ours: it was not made', () => {
    const screen = play(
      initialScreen,
      read(detail({ refundableAmountCents: 100 }), { ...saved, amountCents: cents(600) }),
    );
    expect(screen.notice?.outcome).toBe('notMade');
    expect(screen.flow.kind).toBe('entering');
  });
});

describe('after the start', () => {
  const opened = play(initialScreen, read(detail()));

  it('passes flow events to the domain reducer', () => {
    const screen = play(
      opened,
      { type: 'AMOUNT_CHANGED', amountCents: cents(150) },
      { type: 'REQUEST', key: 'k1', note: null },
    );
    expect(screen.flow.kind).toBe('requesting');
    expect(sendKey(screen.flow)).toBe('k1#1');
  });

  it('a read goes in as PAYMENT_READ; a stale one changes nothing', () => {
    const newer = play(opened, read(detail({ version: 3, refundableAmountCents: 450 })));
    expect(newer.flow).toMatchObject({ kind: 'entering', payment: { refundableAmountCents: 450 } });
    expect(play(newer, read(detail({ version: 2 })))).toBe(newer);
  });

  it('an event that does not fit returns the same object', () => {
    expect(play(opened, { type: 'LOST' })).toBe(opened);
  });

  it('a new REQUEST drops the notice about an earlier refund', () => {
    const withNotice: RefundScreen = {
      ...opened,
      notice: { key: 'old', amountCents: cents(600), outcome: 'completed' },
    };
    const screen = play(
      withNotice,
      { type: 'AMOUNT_CHANGED', amountCents: cents(100) },
      { type: 'REQUEST', key: 'k2', note: null },
    );
    expect(screen.notice).toBeNull();
  });
});

describe('shouldClearSaved', () => {
  const requesting = play(initialScreen, read(detail(), saved));

  it('keeps the slot while the refund is out', () => {
    expect(shouldClearSaved(requesting, saved, OWNER)).toBe(false);
  });

  it('clears it once our refund is completed, never a newer key', () => {
    const completed = play(requesting, {
      type: 'CREATED',
      refund: { id: 'ref_1', status: 'completed', amountCents: cents(150) },
      replayed: true,
    });
    expect(completed.flow.kind).toBe('completed');
    expect(shouldClearSaved(completed, saved, OWNER)).toBe(true);
    expect(shouldClearSaved(completed, { ...saved, key: 'newer' }, OWNER)).toBe(false);
    expect(shouldClearSaved(completed, null, OWNER)).toBe(false);
  });

  it('clears it after a refusal for this payment', () => {
    const failed = play(requesting, {
      type: 'REJECTED',
      reason: 'exceeds',
      code: 'refund_exceeds_payment',
    });
    expect(failed.flow.kind).toBe('failed');
    expect(shouldClearSaved(failed, saved, OWNER)).toBe(true);
    expect(shouldClearSaved(failed, { ...saved, paymentId: 'pay_9' }, OWNER)).toBe(false);
  });

  it('clears it when an earlier refund settled or was not made', () => {
    const notMade = play(
      initialScreen,
      read(detail({ refundableAmountCents: 100 }), { ...saved, amountCents: cents(600) }),
    );
    expect(shouldClearSaved(notMade, saved, OWNER)).toBe(true);
  });
});

describe('resumePaymentId', () => {
  it("opens the owner's saved refund, nobody else's", () => {
    expect(resumePaymentId(saved, OWNER)).toBe('pay_1');
    expect(resumePaymentId(saved, 'cashier-campus-2')).toBeNull();
    expect(resumePaymentId(null, OWNER)).toBeNull();
  });
});
