import { toPaymentDetail } from '@mensa/api';
import { cents, initialRefundIntent, refundIntentReducer } from '@mensa/domain';
import { describe, expect, it } from 'vitest';
import {
  amountInputText,
  checkAmount,
  EARLIER_SKEW_MS,
  failSentenceKey,
  findEarlierRefund,
  flowNeedsReads,
  refundBlock,
  refundPollMs,
} from './detail';
import { detail, refund } from './fixtures.test-util';

const NOW = Date.parse('2026-10-31T09:30:00Z');

describe('refundBlock', () => {
  it('shows the form while the server says something can be refunded', () => {
    expect(refundBlock(detail(), NOW)).toBeNull();
    expect(refundBlock(detail({ refundableAmountCents: 1 }), NOW)).toBeNull();
  });

  it('pending or declined: only confirmed payments can be refunded', () => {
    expect(refundBlock(detail({ status: 'pending' }), NOW)).toBe('notConfirmed');
    expect(refundBlock(detail({ status: 'declined', refundableAmountCents: 0 }), NOW)).toBe(
      'notConfirmed',
    );
  });

  it('explains a 0: fully refunded, the rest pending, the window, or unknown', () => {
    const none = { refundableAmountCents: 0 };
    expect(refundBlock(detail({ ...none, refundedAmountCents: 600 }), NOW)).toBe('fullyRefunded');
    expect(
      refundBlock(
        detail({ ...none, refundedAmountCents: 150, pendingRefundAmountCents: 450 }),
        NOW,
      ),
    ).toBe('restPending');
    // Live on 31 Oct: a payment of 30 Sep had refundable 0 with nothing refunded.
    expect(refundBlock(detail({ ...none, createdAt: '2026-09-30T12:57:38.998Z' }), NOW)).toBe(
      'windowClosed',
    );
    expect(refundBlock(detail(none), NOW)).toBe('nothingLeft');
  });
});

describe('checkAmount', () => {
  const refundable = cents(600);

  it('takes comma and dot, with integer maths', () => {
    expect(checkAmount('1,50', refundable)).toEqual({ kind: 'ok', amountCents: 150 });
    expect(checkAmount('1.5', refundable)).toEqual({ kind: 'ok', amountCents: 150 });
    expect(checkAmount(' 6 ', refundable)).toEqual({ kind: 'ok', amountCents: 600 });
    // 0.29 * 100 is 28.999999999999996 in floating point; integer maths gives 29.
    expect(checkAmount('0,29', refundable)).toEqual({ kind: 'ok', amountCents: 29 });
  });

  it('empty is not an error yet', () => {
    expect(checkAmount('', refundable)).toEqual({ kind: 'empty' });
    expect(checkAmount('  ', refundable)).toEqual({ kind: 'empty' });
  });

  it.each(['0', '0,0', '0.00', '00'])('%s is zero, not "not an amount"', (text) => {
    expect(checkAmount(text, refundable)).toEqual({ kind: 'zero' });
  });

  it.each(['abc', '3,405', '-3', '3 €', '1.234,50', ','])('%s is not an amount', (text) => {
    expect(checkAmount(text, refundable)).toEqual({ kind: 'invalid' });
  });

  it('more than the refundable amount', () => {
    expect(checkAmount('99', refundable)).toEqual({ kind: 'exceeds', amountCents: 9900 });
    expect(checkAmount('6,01', refundable)).toEqual({ kind: 'exceeds', amountCents: 601 });
  });
});

describe('failSentenceKey', () => {
  it('has a sentence for every reason', () => {
    expect(failSentenceKey('exceeds')).toBe('till.refunds.failed.exceeds');
    expect(failSentenceKey('window_closed')).toBe('till.refunds.failed.window_closed');
    expect(failSentenceKey('unknown')).toBe('till.refunds.failed.unknown');
  });
});

describe('refundPollMs', () => {
  const half = () => 0.5;
  const entering = refundIntentReducer(initialRefundIntent, {
    type: 'OPEN',
    payment: toPaymentDetail(detail()),
  });
  const requesting = refundIntentReducer(
    refundIntentReducer(entering, { type: 'AMOUNT_CHANGED', amountCents: cents(150) }),
    { type: 'REQUEST', key: 'k', note: null },
  );
  const lost = refundIntentReducer(requesting, { type: 'LOST' });
  const pending = refundIntentReducer(requesting, {
    type: 'CREATED',
    refund: { id: 'ref_1', status: 'pending', amountCents: cents(150) },
    replayed: false,
  });

  it('does not poll a payment nobody is refunding', () => {
    expect(refundPollMs(entering, detail(), false, 0, half)).toBe(false);
    expect(refundPollMs(initialRefundIntent, undefined, false, 0, half)).toBe(false);
  });

  it('does not poll while the first POST is simply out (its answer will come)', () => {
    expect(flowNeedsReads(requesting)).toBe(false);
    expect(refundPollMs(requesting, detail(), false, 0, half)).toBe(false);
  });

  it('polls after a lost answer and while our refund is pending: 1 s, 2 s, 4 s, then 5 s', () => {
    expect(flowNeedsReads(lost)).toBe(true);
    expect(refundPollMs(lost, detail(), false, 0, half)).toBe(750);
    expect(refundPollMs(pending, detail(), false, 1, half)).toBe(1500);
    expect(refundPollMs(pending, detail(), false, 2, half)).toBe(3000);
    expect(refundPollMs(pending, detail(), false, 9, half)).toBe(3750);
  });

  it('polls while any refund of the payment is pending, or an earlier one is checked', () => {
    const withPending = detail({ refunds: [refund()] });
    expect(refundPollMs(entering, withPending, false, 0, half)).toBe(750);
    expect(refundPollMs(initialRefundIntent, detail(), true, 0, half)).toBe(750);
  });
});

describe('findEarlierRefund', () => {
  const saved = { amountCents: 600, createdAt: '2026-10-31T09:00:00.000Z' };

  it('finds the refund with our amount made after the intent was written', () => {
    const ours = refund({ id: 'ref_2', amountCents: 600, createdAt: '2026-10-31T09:00:00.400Z' });
    const older = refund({ id: 'ref_0', amountCents: 600, createdAt: '2026-10-31T08:00:00Z' });
    const other = refund({ id: 'ref_3', amountCents: 150, createdAt: '2026-10-31T09:00:01Z' });
    expect(findEarlierRefund(saved, [older, other, ours])).toBe(ours);
  });

  it('allows the server clock to be a little behind', () => {
    const within = new Date(Date.parse(saved.createdAt) - EARLIER_SKEW_MS).toISOString();
    expect(
      findEarlierRefund(saved, [refund({ amountCents: 600, createdAt: within })]),
    ).toBeDefined();
  });

  it('none: the POST before the restart never landed', () => {
    expect(findEarlierRefund(saved, [])).toBeUndefined();
  });
});

describe('amountInputText', () => {
  it('writes the amount as typed, and checkAmount reads it back exactly', () => {
    expect(amountInputText(cents(600), 'de')).toBe('6,00');
    expect(amountInputText(cents(1205), 'en')).toBe('12.05');
    expect(amountInputText(cents(7), 'de')).toBe('0,07');
    expect(checkAmount(amountInputText(cents(450), 'de'), cents(450))).toEqual({
      kind: 'ok',
      amountCents: 450,
    });
  });
});
