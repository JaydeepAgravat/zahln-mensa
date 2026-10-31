import type {
  CheckingPhase as DomainCheckingPhase,
  OrderRead,
  PaymentRead,
  RefundRead,
} from '@mensa/domain';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { dark, light } from './m3';
import {
  attentionReason,
  checkingPhase,
  orderStatus,
  paymentStatus,
  refundStatus,
  toneRoles,
  type CheckingPhase,
  type OrderStatus,
  type PaymentStatus,
  type RefundStatus,
  type StatusStyle,
  type StatusTone,
} from './status';

const ALL: [string, Record<string, StatusStyle>][] = [
  ['order', orderStatus],
  ['payment', paymentStatus],
  ['refund', refundStatus],
  ['checking', checkingPhase],
  ['attention', attentionReason],
];

describe('status styles', () => {
  // Type-level: if the domain adds a status, these fail at typecheck until this package maps it.
  it('cover exactly the domain statuses', () => {
    expectTypeOf<OrderStatus>().toEqualTypeOf<OrderRead['status']>();
    expectTypeOf<PaymentStatus>().toEqualTypeOf<PaymentRead['status']>();
    expectTypeOf<RefundStatus>().toEqualTypeOf<RefundRead['status']>();
    expectTypeOf<CheckingPhase>().toEqualTypeOf<DomainCheckingPhase>();
  });

  it.each(ALL)('every %s status maps to colour roles that exist in both themes', (_name, map) => {
    for (const style of Object.values(map)) {
      const { container, onContainer } = toneRoles[style.tone];
      expect(light).toHaveProperty(container);
      expect(light).toHaveProperty(onContainer);
      expect(dark).toHaveProperty(container);
      expect(dark).toHaveProperty(onContainer);
    }
  });

  it.each(ALL)('every %s status has an icon and a label key under its group', (name, map) => {
    for (const [status, style] of Object.entries(map)) {
      expect(style.icon).not.toBe('');
      expect(style.labelKey).toBe(`status.${name}.${status}`);
    }
  });

  // The colour rule from the design system, written out once so a slip is a failing test.
  it('follows the tone rule', () => {
    const tones = (map: Record<string, StatusStyle>): Record<string, StatusTone> =>
      Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v.tone]));
    expect(tones(orderStatus)).toEqual({
      open: 'progress',
      paying: 'progress',
      paid: 'success',
      expired: 'error',
    });
    expect(tones(paymentStatus)).toEqual({
      pending: 'warning',
      confirmed: 'success',
      declined: 'error',
    });
    expect(tones(refundStatus)).toEqual({
      pending: 'warning',
      completed: 'success',
      failed: 'error',
    });
    expect(Object.values(tones(checkingPhase))).toEqual(['warning', 'warning', 'warning']);
    expect(tones(attentionReason)).toEqual({
      pending_too_long: 'warning',
      refund_pending_too_long: 'warning',
      refund_failed: 'error',
    });
  });
});
