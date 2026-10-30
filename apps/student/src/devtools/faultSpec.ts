// Reads the dev fault switch from one line of text, e.g. "loseAfter=once,duplicate=always".
// Pure (no React Native), so Vitest checks it; faults.ts applies the result to the client.
//
// Syntax: comma-separated `name=value` pairs.
// - latencyMs=<ms>                              wait before sending
// - failBefore|loseAfter|drop|staleRead|expireSession|duplicate = off|once|always
// - on=pay (default) | paymentRead              which requests the faults touch:
//     pay          POST /orders/{id}/payments (the pay POST)
//     paymentRead  GET /payments/{id} (the poll while checking)
import { createFaultSettings, type FaultSettings, type Fire } from '@mensa/api/faults';

/** Which requests the faults apply to. */
export type FaultTarget = 'pay' | 'paymentRead';

export interface FaultSpec {
  settings: FaultSettings;
  target: FaultTarget;
  /** Parts that could not be read; shown in the Metro log so a typo is not silent. */
  problems: string[];
}

const FIRES: readonly Fire[] = ['off', 'once', 'always'];
const FIRE_NAMES = [
  'failBefore',
  'loseAfter',
  'drop',
  'staleRead',
  'expireSession',
  'duplicate',
] as const;
type FireName = (typeof FIRE_NAMES)[number];

function isFireName(name: string): name is FireName {
  return (FIRE_NAMES as readonly string[]).includes(name);
}

function isFire(value: string): value is Fire {
  return (FIRES as readonly string[]).includes(value);
}

/** Parses the spec; an empty or missing spec means every fault off. */
export function parseFaultSpec(text: string | undefined): FaultSpec {
  const settings = createFaultSettings();
  let target: FaultTarget = 'pay';
  const problems: string[] = [];
  for (const part of (text ?? '').split(',')) {
    const pair = part.trim();
    if (pair === '') continue;
    const [name = '', value = ''] = pair.split('=', 2).map((s) => s.trim());
    if (name === 'on' && (value === 'pay' || value === 'paymentRead')) {
      target = value;
    } else if (name === 'latencyMs' && /^\d+$/.test(value)) {
      settings.latencyMs = Number(value);
    } else if (isFireName(name) && isFire(value)) {
      settings[name] = value;
    } else {
      problems.push(pair);
    }
  }
  return { settings, target, problems };
}

/** True for the requests `target` names. Matched on the URL text: RN's URL class is incomplete. */
export function matchesTarget(target: FaultTarget, method: string, url: string): boolean {
  switch (target) {
    case 'pay':
      return method === 'POST' && /\/orders\/[^/?#]+\/payments([?#]|$)/.test(url);
    case 'paymentRead':
      return method === 'GET' && /\/payments\/[^/?#]+([?#]|$)/.test(url);
  }
}
