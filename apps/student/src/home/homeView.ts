// What home shows for the config gate (GET /config, read at start). Pure, so Vitest tests it.
//
// The spec says to read /config "at app start and before paying". Home is the start, so it
// warns early; the pay screen still decides on its own (the same cached answer), and the
// server checks both switches again on the pay POST.
import type { ConfigGate } from '../pay/configGate';

export interface HomeView {
  /** A message on home: payments paused, an update required, or nothing. */
  notice: 'paused' | 'updateRequired' | null;
  /** Where "Scan QR code" leads. */
  scanTo: '/scan' | '/update-required';
}

export function homeView(gate: ConfigGate): HomeView {
  switch (gate) {
    // Scanning stays open: the pay screen says "paused" again and keeps the order in view,
    // and payments may be back on by the time a code is scanned.
    case 'paymentsDisabled':
      return { notice: 'paused', scanTo: '/scan' };
    // This version can never pay, so scanning would only end on the update screen anyway.
    case 'updateRequired':
      return { notice: 'updateRequired', scanTo: '/update-required' };
    // Loading or failed: home never waits for /config or blocks on it.
    case 'unknown':
    case 'ok':
      return { notice: null, scanTo: '/scan' };
  }
}
