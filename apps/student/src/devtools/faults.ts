// The dev fault switch, for proving the lost-answer paths on a device against the live server
// (the live server never answered 502/503/504 in our tests). Stopgap until a dev panel route:
// the faults are read once, from EXPO_PUBLIC_FAULTS, when the bundle is built:
//
//   EXPO_PUBLIC_FAULTS="loseAfter=once,duplicate=always" WITH_ROZENITE=true \
//     npx expo start --dev-client --clear
//
// Expo inlines EXPO_PUBLIC_* variables into the bundle at build time, so the value is fixed
// until Metro restarts (--clear, so no cached file keeps the old value). In a release build
// __DEV__ is false and nothing is installed; EAS builds never set the variable either.
import type { Api } from '@mensa/api';
import { createFaultMiddleware } from '@mensa/api/faults';
import { matchesTarget, parseFaultSpec } from './faultSpec';

/** Adds the fault middleware to the app's client when the Metro shell asked for faults. */
export function installDevFaults(api: Api, baseUrl: string): void {
  if (!__DEV__) return;
  const text = process.env.EXPO_PUBLIC_FAULTS;
  if (text === undefined || text.trim() === '') return;
  const { settings, target, problems } = parseFaultSpec(text);
  if (problems.length > 0) console.warn(`[faults] ignored: ${problems.join(', ')}`);
  // `use` adds it after the standard headers, so the faults see the finished request
  // (Idempotency-Key included) and every response the real server sends.
  api.raw.use(
    createFaultMiddleware(settings, {
      baseUrl,
      match: (request) => matchesTarget(target, request.method, request.url),
    }),
  );
  // A warning on purpose: it shows as a yellow box in the dev app, so nobody forgets that
  // the network is being broken on purpose.
  console.warn(`[faults] active on ${target}: ${JSON.stringify(settings)}`);
}
