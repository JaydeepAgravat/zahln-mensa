// Short names for the shapes in the generated schema.
//
// `schema.d.ts` is generated from openapi.json and must never be edited by hand. Its types
// are deep paths like components['schemas']['Order']; these aliases give them short names.
// They are types only: nothing here exists at runtime.
//
// How the spec's "may be null" fields come out: a property written as
// `anyOf: [{type: string}, {type: null}]` and NOT in `required` becomes `paymentId?: string | null`
// (may be missing, may be null). Our tsconfig has `exactOptionalPropertyTypes`, so in our own
// domain types `paymentId?: string` does NOT accept null. The mappers that turn these API shapes
// into domain shapes (a later commit) must turn null into "absent".
// A field with a `default` in the spec (e.g. Problem.detail, default null; currency, default
// "EUR") is generated as always present, because the server always fills in the default.

import type { components, paths } from './schema';

type Schemas = components['schemas'];

/** The typed list of every URL and method in the spec. openapi-fetch reads this. */
export type { components, paths };

/** An order as GET /orders/{orderId} returns it. Payer and cashier see different optional fields. */
export type Order = Schemas['Order'];
/** One payment, as in the pay POST answer and in the payments list. */
export type Payment = Schemas['Payment'];
/** A payment with its refunds and history (GET /payments/{paymentId}). */
export type PaymentDetail = Schemas['PaymentDetail'];
/** One refund of a payment. */
export type Refund = Schemas['Refund'];
/** The error body of every failed request (application/problem+json). */
export type Problem = Schemas['Problem'];
/** What POST /sessions returns: the access token, when it ends, and who logged in. */
export type Session = Schemas['Session'];
/** The logged-in user. */
export type User = Schemas['User'];
/** A mensa with its tills and menu. */
export type Mensa = Schemas['Mensa'];
/** One dish or drink on a mensa's menu, with its name in both languages and three prices. */
export type MenuItem = Schemas['MenuItem'];
/** A text the server sends in German and English: `{ de, en }`. The app picks one. */
export type LocalizedText = Schemas['LocalizedText'];
/** One price (or total) per price group, in cents: `{ student, staff, guest }`. */
export type Prices = Schemas['Prices'];
/** One till of a mensa: `{ id, name }`. */
export type Till = Schemas['Till'];
/** The finance dashboard's totals for one day. */
export type DailyTotals = Schemas['DailyTotals'];
/** GET /config: minimum app version and the payments kill switch. */
export type AppConfig = Schemas['AppConfig'];
/** One page of GET /payments, with the cursor for the next page (null on the last page). */
export type PaymentPage = Schemas['PaymentPage'];
/** Body of POST /sessions. */
export type LoginRequest = Schemas['LoginRequest'];
/** Body of POST /orders: the items the cashier rang up. */
export type CreateOrder = Schemas['CreateOrder'];
/** Body of POST /orders/{orderId}/payments: the amount the payer agreed to. */
export type CreatePayment = Schemas['CreatePayment'];
/** Body of POST /payments/{paymentId}/refunds. */
export type CreateRefund = Schemas['CreateRefund'];
/** GET /mensas: every mensa with its tills and menu. */
export type MensaList = Schemas['MensaList'];
/** The filters GET /payments accepts (all optional). */
export type PaymentFilters = NonNullable<paths['/payments']['get']['parameters']['query']>;

/** open → paying → paid, or open → expired. */
export type OrderStatus = Order['status'];
/** pending → confirmed | declined. Only `confirmed` means paid. */
export type PaymentStatus = Payment['status'];
/** pending → completed | failed. */
export type RefundStatus = Refund['status'];
/** Who the user is: a payer (student, staff, guest), a cashier, or finance. */
export type UserRole = User['role'];
/** Which price a payer pays. */
export type PriceGroup = Payment['priceGroup'];
/** Why the dashboard lists a payment under "needs attention". */
export type AttentionReason = Payment['attentionReasons'][number];
