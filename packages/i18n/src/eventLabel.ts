// Which sentence each kind of payment history event gets: "Payment confirmed", "Refund
// failed". The student's payment detail and the dashboard's both draw the same history
// (GET /payments/{id} → history), so the map lives here, next to the sentences
// (detail.event.* in en.json and de.json), instead of once per app.
//
// Why the event kinds are written out here and not taken from @mensa/api: this package
// depends on @mensa/domain only, and @mensa/api does too; texts must not depend on the HTTP
// client. So the union below is a copy of the spec's list, and packages/api checks the copy
// (eventTypes.test.ts: the api's event type must EQUAL this union, a type-level test that
// fails `pnpm typecheck` when the spec gains, loses or renames a kind). The copy cannot drift
// unnoticed, and the dependency still points one way.

/** The kinds of history event the spec lists, oldest to newest in a payment's life. */
export const PAYMENT_EVENT_TYPES = [
  'payment_created',
  'payment_confirmed',
  'payment_declined',
  'refund_requested',
  'refund_completed',
  'refund_failed',
] as const;

export type PaymentEventType = (typeof PAYMENT_EVENT_TYPES)[number];

// One key per kind. `satisfies` makes TypeScript check that every kind has an entry, and
// that no entry is for a kind that does not exist.
const EVENT_KEYS = {
  payment_created: 'detail.event.payment_created',
  payment_confirmed: 'detail.event.payment_confirmed',
  payment_declined: 'detail.event.payment_declined',
  refund_requested: 'detail.event.refund_requested',
  refund_completed: 'detail.event.refund_completed',
  refund_failed: 'detail.event.refund_failed',
} as const satisfies Record<PaymentEventType, string>;

export type EventLabelKey = (typeof EVENT_KEYS)[PaymentEventType];

/**
 * The translation key for a history event, or null for a kind this build does not know.
 * The parameter is a plain string on purpose: the server may send a kind added after the app
 * was built, and the screen then shows the raw kind instead of crashing or hiding the event.
 * Object.hasOwn, not `in`: "toString" and "__proto__" are not event kinds.
 */
export function eventLabelKey(type: string): EventLabelKey | null {
  return Object.hasOwn(EVENT_KEYS, type) ? EVENT_KEYS[type as PaymentEventType] : null;
}
