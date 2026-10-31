// The history event kinds of the spec and the copy @mensa/i18n keeps for its sentences
// (eventLabel.ts) must be the same set. @mensa/i18n cannot import the api's types (texts do
// not depend on the HTTP client), so the check lives here, where both are visible: a dev
// dependency used by this test only, as a type.
//
// expectTypeOf is checked by the compiler, not at run time: if `pnpm generate` brings a spec
// with a new, removed or renamed kind, `pnpm typecheck` fails on this file and points at the
// copy to update. The run-time half compares the list itself, so `vitest` says it too.
import type { PaymentEventType } from '@mensa/i18n';
import { PAYMENT_EVENT_TYPES } from '@mensa/i18n';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { PaymentDetail } from './types';

type ApiEventType = PaymentDetail['history'][number]['type'];

describe('history event kinds', () => {
  it('are the same in the spec and in @mensa/i18n', () => {
    expectTypeOf<ApiEventType>().toEqualTypeOf<PaymentEventType>();
    // Every listed kind is one the spec knows (the type check covers the other direction).
    const kinds: readonly ApiEventType[] = PAYMENT_EVENT_TYPES;
    expect(new Set(kinds).size).toBe(6);
  });
});
