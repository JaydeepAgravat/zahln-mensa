import { createFaultSettings } from '@mensa/api/faults';
import { describe, expect, it } from 'vitest';
import { matchesTarget, parseFaultSpec } from './faultSpec';

describe('parseFaultSpec', () => {
  it('reads nothing as all faults off, on the pay POST', () => {
    expect(parseFaultSpec(undefined)).toEqual({
      settings: createFaultSettings(),
      target: 'pay',
      problems: [],
    });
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

  it('collects what it cannot read instead of guessing', () => {
    const spec = parseFaultSpec('drop=twice,lose=once,latencyMs=fast,on=all,failBefore=once');
    expect(spec.problems).toEqual(['drop=twice', 'lose=once', 'latencyMs=fast', 'on=all']);
    expect(spec.settings).toEqual({ ...createFaultSettings(), failBefore: 'once' });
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
});
