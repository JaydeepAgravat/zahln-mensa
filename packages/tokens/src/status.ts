// How every status looks: a tone (which colour pair), a MaterialIcons icon and an i18n key.
// The rule from the design system: a status is never shown by colour alone. A chip always has
// the icon AND the word AND the colour, so it still reads for colour-blind users and in greyscale.
//
// Tones (one meaning each, the same in all three apps):
//   progress = something is happening and nobody needs to act  -> primaryContainer (blue)
//   success  = money moved: paid, confirmed, completed          -> successContainer (green)
//   warning  = we do not know yet: pending, checking            -> warningContainer (amber)
//   error    = it did not happen: declined, expired, failed     -> errorContainer (red)
import type { ColorRole } from './m3';

export type StatusTone = 'progress' | 'success' | 'warning' | 'error';

/** The background and the text/icon colour role for each tone. */
export const toneRoles = {
  progress: { container: 'primaryContainer', onContainer: 'onPrimaryContainer' },
  success: { container: 'successContainer', onContainer: 'onSuccessContainer' },
  warning: { container: 'warningContainer', onContainer: 'onWarningContainer' },
  error: { container: 'errorContainer', onContainer: 'onErrorContainer' },
} as const satisfies Record<StatusTone, { container: ColorRole; onContainer: ColorRole }>;

// The MaterialIcons glyph names we use. Kept as plain strings so this package needs no icon
// library; the app checks them against @expo/vector-icons' glyph map when it renders them.
export type StatusIcon =
  | 'schedule'
  | 'sync'
  | 'check-circle'
  | 'timer-off'
  | 'hourglass-empty'
  | 'hourglass-top'
  | 'help-outline'
  | 'cancel'
  | 'error-outline';

export interface StatusStyle {
  tone: StatusTone;
  icon: StatusIcon;
  /** Key into the translations (the i18n package arrives in F2). */
  labelKey: string;
}

// The status unions are spelled out here so this package has no dependency on @mensa/domain.
// status.test.ts proves they are exactly the domain's types, so they cannot drift apart.
export type OrderStatus = 'open' | 'paying' | 'paid' | 'expired';
export type PaymentStatus = 'pending' | 'confirmed' | 'declined';
export type RefundStatus = 'pending' | 'completed' | 'failed';
export type CheckingPhase = 'checking' | 'taking_longer' | 'still_checking';
/**
 * Why the server says a payment needs a person (Payment.attentionReasons). Spelled out like the
 * statuses; the dashboard's test proves it equals @mensa/api's AttentionReason (this package
 * does not depend on the API package).
 */
export type AttentionReason = 'pending_too_long' | 'refund_pending_too_long' | 'refund_failed';

export const orderStatus = {
  /** Waiting for the student to pay. */
  open: { tone: 'progress', icon: 'schedule', labelKey: 'status.order.open' },
  /** A payment was started and is being processed. */
  paying: { tone: 'progress', icon: 'sync', labelKey: 'status.order.paying' },
  paid: { tone: 'success', icon: 'check-circle', labelKey: 'status.order.paid' },
  expired: { tone: 'error', icon: 'timer-off', labelKey: 'status.order.expired' },
} as const satisfies Record<OrderStatus, StatusStyle>;

export const paymentStatus = {
  /** The server has not decided yet: unknown, so warning, never "failed". */
  pending: { tone: 'warning', icon: 'hourglass-empty', labelKey: 'status.payment.pending' },
  confirmed: { tone: 'success', icon: 'check-circle', labelKey: 'status.payment.confirmed' },
  declined: { tone: 'error', icon: 'cancel', labelKey: 'status.payment.declined' },
} as const satisfies Record<PaymentStatus, StatusStyle>;

export const refundStatus = {
  pending: { tone: 'warning', icon: 'hourglass-empty', labelKey: 'status.refund.pending' },
  completed: { tone: 'success', icon: 'check-circle', labelKey: 'status.refund.completed' },
  failed: { tone: 'error', icon: 'error-outline', labelKey: 'status.refund.failed' },
} as const satisfies Record<RefundStatus, StatusStyle>;

/** The three phases of the checking screen (no answer yet): all unknown, so all warning. */
export const checkingPhase = {
  checking: { tone: 'warning', icon: 'sync', labelKey: 'status.checking.checking' },
  taking_longer: {
    tone: 'warning',
    icon: 'hourglass-top',
    labelKey: 'status.checking.taking_longer',
  },
  still_checking: {
    tone: 'warning',
    icon: 'help-outline',
    labelKey: 'status.checking.still_checking',
  },
} as const satisfies Record<CheckingPhase, StatusStyle>;

/**
 * The reasons a payment needs attention, as chips on the dashboard. Waiting too long is not a
 * failure yet (the bank or the refund may still answer), so warning; a failed refund means
 * money that should go back did not, so error.
 */
export const attentionReason = {
  /** The payment has been pending for longer than the server's limit. */
  pending_too_long: {
    tone: 'warning',
    icon: 'hourglass-top',
    labelKey: 'status.attention.pending_too_long',
  },
  /** A refund of it has been pending for longer than the server's limit. */
  refund_pending_too_long: {
    tone: 'warning',
    icon: 'hourglass-top',
    labelKey: 'status.attention.refund_pending_too_long',
  },
  refund_failed: {
    tone: 'error',
    icon: 'error-outline',
    labelKey: 'status.attention.refund_failed',
  },
} as const satisfies Record<AttentionReason, StatusStyle>;
