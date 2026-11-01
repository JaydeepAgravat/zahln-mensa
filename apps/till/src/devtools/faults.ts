// The dev fault switch on the till, the same middleware and the same text as the student app
// (@mensa/api/faults), read once at start:
//
// - Web (`pnpm --filter @mensa/till web`): from the page's query string,
//     http://localhost:8081/?faults=on=order,loseAfter=once,duplicate=always
//   Reloading the page with another ?faults= changes them; no Metro restart.
// - Android / iOS: from EXPO_PUBLIC_FAULTS, inlined when Metro bundles, as in the student app:
//     EXPO_PUBLIC_FAULTS="on=refund,loseAfter=once" pnpm --filter @mensa/till start --clear
//
// No faults screen here, on purpose: the till is a kiosk the cashiers use all day, and nobody
// at the counter should come across a screen that breaks the network. The URL and the variable
// are only within reach of whoever runs the dev server.
//
// Dev only: in the exported web build and in release APKs __DEV__ is false and nothing is read
// or installed, so the deployed till ignores ?faults=. Nothing new is loaded either, so the
// web build (`web.output: 'single'`) and the CSP in public/_headers are unchanged.
import type { Api } from '@mensa/api';
import {
  createFaultMiddleware,
  isAnyFaultOn,
  matchesTarget,
  parseFaultSpec,
} from '@mensa/api/faults';
import { Platform } from 'react-native';

/** Adds the fault middleware to the till's client when the dev server asked for faults. */
export function installDevFaults(api: Api, baseUrl: string): void {
  if (!__DEV__) return;
  const text = readFaultText();
  if (text === undefined || text.trim() === '') return;
  // Without on=, the faults hit the order POST: the till's own money-and-orders request
  // (the student app's default, the pay POST, is never sent by a till).
  const { settings, target, problems } = parseFaultSpec(text, 'order');
  if (problems.length > 0) console.warn(`[faults] ignored: ${problems.join(', ')}`);
  // `use` adds it after the standard headers, so the faults see the finished request
  // (Idempotency-Key included) and every response the real server sends. The target cannot
  // change while the till runs, so it is read once here.
  api.raw.use(
    createFaultMiddleware(settings, {
      baseUrl,
      match: (request) => matchesTarget(target, request.method, request.url),
    }),
  );
  // A warning on purpose: in the browser console and the dev app's yellow box, so nobody
  // forgets that the network is being broken on purpose.
  if (isAnyFaultOn(settings)) {
    console.warn(`[faults] active on ${target}: ${JSON.stringify(settings)}`);
  }
}

/**
 * The spec text, or undefined. On the web `location.search` is the "?faults=…" part of the
 * address; URLSearchParams decodes it (the value may contain = and , as they are). Read when
 * the app starts, before Expo Router changes the address on the first navigation.
 */
function readFaultText(): string | undefined {
  if (Platform.OS === 'web') {
    return new URLSearchParams(globalThis.location?.search ?? '').get('faults') ?? undefined;
  }
  return process.env.EXPO_PUBLIC_FAULTS;
}
