// The dev fault switch, for proving the lost-answer paths on a device against the live server
// (the live server never answered 502/503/504 in our tests). Two ways to set it:
//
// 1. While the app runs (the usual way): Home → "Faults (dev)" (app/faults.tsx). A change
//    applies to the next request; no Metro restart.
// 2. Cold start: faults that must already be on for the very first request, e.g. a session
//    that expires during the restore at start. Read once, when the bundle is built:
//
//      EXPO_PUBLIC_FAULTS="on=pay,loseAfter=once,duplicate=always" WITH_ROZENITE=true \
//        npx expo start --dev-client --clear
//
//    Expo inlines EXPO_PUBLIC_* variables into the bundle at build time, so the value is fixed
//    until Metro restarts (--clear, so no cached file keeps the old value). The faults screen
//    starts from it and can change it from there.
//
// In a release build __DEV__ is false and nothing is installed; EAS builds never set the
// variable either.
import type { Api } from '@mensa/api';
import {
  createFaultMiddleware,
  isAnyFaultOn,
  matchesTarget,
  parseFaultSpec,
} from '@mensa/api/faults';
import { createFaultStore } from './faultStore';

// Read once, when this file loads. Kept so installDevFaults can report what it could not read.
const coldStart = parseFaultSpec(process.env.EXPO_PUBLIC_FAULTS);

/** The app's one fault store: the middleware reads it, the faults screen edits it. */
export const faultStore = createFaultStore(coldStart);

/** Adds the fault middleware to the app's client in every dev build. */
export function installDevFaults(api: Api, baseUrl: string): void {
  if (!__DEV__) return;
  if (coldStart.problems.length > 0) {
    console.warn(`[faults] ignored: ${coldStart.problems.join(', ')}`);
  }
  // Installed even with every fault off, so the faults screen can switch them on later; with
  // all off the middleware hands every request through untouched (tested in @mensa/api).
  // `use` adds it after the standard headers, so the faults see the finished request
  // (Idempotency-Key included) and every response the real server sends.
  api.raw.use(
    createFaultMiddleware(faultStore.settings, {
      baseUrl,
      // The target is read on every request, so a change on the screen applies to the next one.
      match: (request) => matchesTarget(faultStore.read().target, request.method, request.url),
    }),
  );
  // A warning on purpose: it shows as a yellow box in the dev app, so nobody forgets that
  // the network is being broken on purpose. Only when something is on at start.
  const { settings, target } = faultStore.read();
  if (isAnyFaultOn(settings)) {
    console.warn(`[faults] active on ${target}: ${JSON.stringify(settings)}`);
  }
}
