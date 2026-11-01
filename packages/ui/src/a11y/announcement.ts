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

/**
 * Title and hint as ONE spoken sentence, for an element that a screen reader reads as a block
 * (the pay screen's messages and the no-screen-lock notice), and for the iOS announcement.
 *
 * Why build it ourselves: left alone, TalkBack joins the children's texts and then adds its own
 * pause and the role ("… at the till.. Heading"). So:
 * - no separator of ours after a part that already ends a sentence ("…", ".", "?", "!", ":"),
 *   ". " otherwise;
 * - no full stop at the very end: the reader puts its own pause there before the role.
 * Empty and missing parts are skipped (a message without a hint is just its title).
 */
export function spokenText(parts: readonly (string | undefined)[]): string {
  let text = '';
  for (const part of parts) {
    const words = part?.trim() ?? '';
    if (words === '') continue;
    if (text === '') text = words;
    else text += (/[.!?…:]$/.test(text) ? ' ' : '. ') + words;
  }
  return text.replace(/\.+$/, '');
}
