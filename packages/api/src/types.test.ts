// Type-level tests: they check the generated types, not runtime behaviour.
// expectTypeOf(...) does nothing at runtime; a wrong type fails `tsc` (pnpm typecheck).
// Vitest still runs the file, so each `it` also shows up as a passing test.
import { describe, expectTypeOf, it } from 'vitest';
import type { Order, OrderStatus, PaymentStatus, Problem, paths } from './index';

type PayPost = paths['/orders/{orderId}/payments']['post'];

describe('generated schema', () => {
  it('has the four order states as a union, not string', () => {
    expectTypeOf<OrderStatus>().toEqualTypeOf<'open' | 'paying' | 'paid' | 'expired'>();
  });

  it('has the three payment states', () => {
    expectTypeOf<PaymentStatus>().toEqualTypeOf<'pending' | 'confirmed' | 'declined'>();
  });

  it('types a nullable, non-required field as optional and nullable', () => {
    expectTypeOf<Order['paymentId']>().toEqualTypeOf<string | null | undefined>();
  });

  it('has the pay POST with a required Idempotency-Key header', () => {
    expectTypeOf<PayPost['parameters']['header']['Idempotency-Key']>().toEqualTypeOf<
      string | null
    >();
    expectTypeOf<PayPost['parameters']['path']>().toEqualTypeOf<{ orderId: string }>();
    expectTypeOf<PayPost['requestBody']['content']['application/json']>().toEqualTypeOf<{
      amountCents: number;
    }>();
  });

  it('has the problem fields the reducers read', () => {
    expectTypeOf<Problem>().toExtend<{ code: string; status: number; retryable: boolean }>();
  });
});
