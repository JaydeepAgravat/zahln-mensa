// The one rule behind every spoken status change: say a text once, when it changes, and never
// again while it stays the same. Pure, so Vitest checks it; useAnnounce.ts applies it on iOS.
//
// Why this matters on the pay screen: the checking screen re-renders every second (the phase
// is worked out from server time) and the payment is polled every few seconds. If every render
// spoke, the student would hear "Checking your payment" over and over and could not use the
// screen reader for anything else.

/**
 * What to say now, given what was said last (`previous`, null: nothing yet) and the text the
 * screen shows now (`next`; '' means "nothing to say"). Returns null to stay silent.
 */
export function announcementFor(previous: string | null, next: string): string | null {
  if (next === '' || next === previous) return null;
  return next;
}
