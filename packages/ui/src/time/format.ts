// The countdown's text, as a pure function (no React, no clock), so Vitest tests it in Node.
// Both apps print an order's time left the same way: the student's review, the till's QR screen.

/**
 * Seconds as "m:ss": 299 → "4:59", 60 → "1:00", 9 → "0:09". Negative or fractional input is
 * treated as its whole, non-negative part, so a bad value can never print "-1:-5".
 * The same in German and English, so it needs no translation.
 */
export function formatCountdown(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}
