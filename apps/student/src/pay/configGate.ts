// Whether GET /config lets this app pay right now. Pure, so Vitest tests it in Node.
//
// The server's config has two switches (spec, AppConfig):
// - `paymentsEnabled: false`: ZAHLN's kill switch. Every pay POST would answer 503
//   `payments_disabled`, so we say "payments are paused" before the student even tries.
// - `minAppVersion`: older apps must update. Their pay POST would answer 426
//   `app_version_unsupported`, so we send them to the update screen first.
// The server checks both again on every payment; this only saves the student a useless try.
import type { AppConfig } from '@mensa/api';

/**
 * - `ok`: pay away.
 * - `paymentsDisabled`: the kill switch is on.
 * - `updateRequired`: this app is older than minAppVersion.
 * - `unknown`: no config yet (still loading, or the fetch failed).
 */
export type ConfigGate = 'ok' | 'paymentsDisabled' | 'updateRequired' | 'unknown';

/** Decides the gate from the config (undefined = none yet) and this app's version. */
export function configGate(config: AppConfig | undefined, appVersion: string): ConfigGate {
  if (config === undefined) return 'unknown';
  // Update first: even with payments switched on again, this version could not pay.
  if (compareVersions(appVersion, config.minAppVersion) < 0) return 'updateRequired';
  if (!config.paymentsEnabled) return 'paymentsDisabled';
  return 'ok';
}

/**
 * Compares two dotted version numbers part by part, as numbers: -1 if a is older, 0 if the
 * same, 1 if a is newer.
 * - As numbers, not as text: '1.10.0' is newer than '1.9.0' (as text, "1" < "9" says older).
 * - A missing part counts as 0: '1.0' equals '1.0.0'.
 * - Only the leading digits of a part count, anything else is ignored: '1.2.3-beta' equals
 *   '1.2.3', and a part with no digits ('x') counts as 0. We never ship such versions; this
 *   only makes sure an odd value from the server cannot throw or block everyone.
 */
export function compareVersions(a: string, b: string): -1 | 0 | 1 {
  const left = versionParts(a);
  const right = versionParts(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) {
    const x = left[i] ?? 0;
    const y = right[i] ?? 0;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

/** '1.10.2' → [1, 10, 2]; '1.2.3-beta' → [1, 2, 3]; ' 2 ' → [2]; 'x.1' → [0, 1]. */
function versionParts(version: string): number[] {
  return version
    .trim()
    .split('.')
    .map((part) => {
      const digits = /^\d+/.exec(part);
      return digits === null ? 0 : Number(digits[0]);
    });
}
