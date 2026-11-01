import { describe, expect, it } from 'vitest';
import { createFaultSettings, type FaultSettings } from './faults';
import {
  FAULT_TARGETS,
  formatFaultSpec,
  isAnyFaultOn,
  matchesTarget,
  parseFaultSpec,
  type FaultTarget,
} from './faultSpec';

describe('parseFaultSpec', () => {
  it('reads nothing as all faults off, on the pay POST', () => {
    expect(parseFaultSpec(undefined)).toEqual({
      settings: createFaultSettings(),
      target: 'pay',
      problems: [],
    });
    expect(parseFaultSpec(null).settings).toEqual(createFaultSettings());
    expect(parseFaultSpec('  ').settings).toEqual(createFaultSettings());
  });

  it('reads the lost-answer story', () => {
    const { settings, problems } = parseFaultSpec('loseAfter=once,duplicate=always');
    expect(settings).toEqual({ ...createFaultSettings(), loseAfter: 'once', duplicate: 'always' });
    expect(problems).toEqual([]);
  });

  it('reads latency, spaces and the target', () => {
    const spec = parseFaultSpec(' drop = always , latencyMs=1500, on=paymentRead ');
    expect(spec.settings.drop).toBe('always');
    expect(spec.settings.latencyMs).toBe(1500);
    expect(spec.target).toBe('paymentRead');
  });

  it.each(FAULT_TARGETS)('reads on=%s', (target) => {
    expect(parseFaultSpec(`on=${target}`)).toMatchObject({ target, problems: [] });
  });

  it('uses the default target the app passes when there is no on=', () => {
    expect(parseFaultSpec('failBefore=once', 'order').target).toBe('order');
    expect(parseFaultSpec('on=refund', 'order').target).toBe('refund');
  });

  it('collects what it cannot read instead of guessing', () => {
    const spec = parseFaultSpec(
      'drop=twice,lose=once,latencyMs=fast,on=everything,failBefore=once',
    );
    expect(spec.problems).toEqual(['drop=twice', 'lose=once', 'latencyMs=fast', 'on=everything']);
    expect(spec.settings).toEqual({ ...createFaultSettings(), failBefore: 'once' });
    expect(spec.target).toBe('pay');
  });
});

describe('formatFaultSpec', () => {
  it('writes only the target when every fault is off', () => {
    expect(formatFaultSpec(createFaultSettings(), 'pay')).toBe('on=pay');
  });

  it('writes the target, the latency, then each fault that is on, in check order', () => {
    const settings: FaultSettings = {
      ...createFaultSettings(),
      latencyMs: 1500,
      duplicate: 'always',
      loseAfter: 'once',
    };
    expect(formatFaultSpec(settings, 'order')).toBe(
      'on=order,latencyMs=1500,duplicate=always,loseAfter=once',
    );
  });

  // The summary line on the faults screen must start the next session with the same faults.
  it.each<[FaultSettings, FaultTarget]>([
    [createFaultSettings(), 'all'],
    [{ ...createFaultSettings(), loseAfter: 'once', duplicate: 'always' }, 'pay'],
    [
      {
        latencyMs: 15000,
        failBefore: 'always',
        loseAfter: 'once',
        drop: 'once',
        staleRead: 'always',
        expireSession: 'once',
        duplicate: 'always',
      },
      'orderRead',
    ],
  ])('round trip: parse(format(x)) gives x back (%#)', (settings, target) => {
    expect(parseFaultSpec(formatFaultSpec(settings, target))).toEqual({
      settings,
      target,
      problems: [],
    });
  });
});

describe('isAnyFaultOn', () => {
  it('is false with everything off, true with any switch or a latency', () => {
    expect(isAnyFaultOn(createFaultSettings())).toBe(false);
    expect(isAnyFaultOn({ ...createFaultSettings(), latencyMs: 1500 })).toBe(true);
    expect(isAnyFaultOn({ ...createFaultSettings(), staleRead: 'once' })).toBe(true);
  });
});

describe('matchesTarget', () => {
  const base = 'https://dev.zahln.de';

  it('pay: only the pay POST', () => {
    expect(matchesTarget('pay', 'POST', `${base}/orders/ord_1/payments`)).toBe(true);
    expect(matchesTarget('pay', 'GET', `${base}/orders/ord_1`)).toBe(false);
    expect(matchesTarget('pay', 'POST', `${base}/orders`)).toBe(false);
    expect(matchesTarget('pay', 'POST', `${base}/payments/pay_1/refunds`)).toBe(false);
  });

  it('paymentRead: only GET of one payment', () => {
    expect(matchesTarget('paymentRead', 'GET', `${base}/payments/pay_1`)).toBe(true);
    expect(matchesTarget('paymentRead', 'GET', `${base}/payments?limit=20`)).toBe(false);
    expect(matchesTarget('paymentRead', 'GET', `${base}/orders/ord_1/payments`)).toBe(false);
    expect(matchesTarget('paymentRead', 'POST', `${base}/payments/pay_1/refunds`)).toBe(false);
  });

  it('order: only the POST that creates an order', () => {
    expect(matchesTarget('order', 'POST', `${base}/orders`)).toBe(true);
    expect(matchesTarget('order', 'GET', `${base}/orders`)).toBe(false);
    expect(matchesTarget('order', 'POST', `${base}/orders/ord_1/payments`)).toBe(false);
    expect(matchesTarget('order', 'GET', `${base}/orders/ord_1`)).toBe(false);
  });

  it('orderRead: only GET of one order', () => {
    expect(matchesTarget('orderRead', 'GET', `${base}/orders/ord_1`)).toBe(true);
    expect(matchesTarget('orderRead', 'GET', `${base}/orders/ord_1?x=1`)).toBe(true);
    expect(matchesTarget('orderRead', 'POST', `${base}/orders/ord_1`)).toBe(false);
    expect(matchesTarget('orderRead', 'GET', `${base}/orders/ord_1/payments`)).toBe(false);
    expect(matchesTarget('orderRead', 'POST', `${base}/orders`)).toBe(false);
  });

  it('refund: only the refund POST', () => {
    expect(matchesTarget('refund', 'POST', `${base}/payments/pay_1/refunds`)).toBe(true);
    expect(matchesTarget('refund', 'GET', `${base}/payments/pay_1`)).toBe(false);
    expect(matchesTarget('refund', 'POST', `${base}/orders/ord_1/payments`)).toBe(false);
  });

  it('all: every request (the baseUrl check is the middleware’s job)', () => {
    expect(matchesTarget('all', 'GET', `${base}/config`)).toBe(true);
    expect(matchesTarget('all', 'POST', `${base}/sessions`)).toBe(true);
    expect(matchesTarget('all', 'GET', `${base}/payments?limit=20`)).toBe(true);
  });
});
