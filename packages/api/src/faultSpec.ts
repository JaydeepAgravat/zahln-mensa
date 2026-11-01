// The dev fault switch as one line of text, e.g. "on=pay,loseAfter=once,duplicate=always".
// Pure, so Vitest checks it. Shared by the student app (EXPO_PUBLIC_FAULTS and the faults
// screen's summary line) and the till (?faults= on the web, EXPO_PUBLIC_FAULTS on a device).
//
// Syntax: comma-separated `name=value` pairs.
// - latencyMs=<ms>                              wait before sending
// - failBefore|paused|loseAfter|drop|staleRead|expireSession|duplicate = off|once|always
// - on=<target>                                 which requests the faults touch (TARGET_REQUESTS)
// Whole app (they ignore on=):
// - appVersion=<x.y.z>                          sent as X-App-Version instead of the real one
// - paymentsEnabled=true|false                  in every GET /config answer
// - minAppVersion=<x.y.z>                       in every GET /config answer
import { createFaultSettings, type FaultSettings, type Fire } from './faults';

/** Which requests the faults apply to. The order is the order the faults screen lists them in. */
export const FAULT_TARGETS = ['pay', 'paymentRead', 'order', 'orderRead', 'refund', 'all'] as const;
export type FaultTarget = (typeof FAULT_TARGETS)[number];

/**
 * The request each target names, written the way the spec writes it. Shown as it is on the
 * faults screen: an HTTP method and a path are the same in every language, so not translated.
 */
export const TARGET_REQUESTS: Record<FaultTarget, string> = {
  pay: 'POST /orders/{id}/payments',
  paymentRead: 'GET /payments/{id}',
  order: 'POST /orders',
  orderRead: 'GET /orders/{id}',
  refund: 'POST /payments/{id}/refunds',
  // Every request to our server (the middleware never touches other servers).
  all: '*',
};

/** The faults that take off | once | always, in the order the middleware checks them. */
export const FIRE_NAMES = [
  'expireSession',
  'failBefore',
  'paused',
  'drop',
  'duplicate',
  'loseAfter',
  'staleRead',
] as const;
export type FireName = (typeof FIRE_NAMES)[number];

export const FIRES: readonly Fire[] = ['off', 'once', 'always'];

export interface FaultSpec {
  settings: FaultSettings;
  target: FaultTarget;
  /** Parts that could not be read; shown in the Metro log so a typo is not silent. */
  problems: string[];
}

function isFireName(name: string): name is FireName {
  return (FIRE_NAMES as readonly string[]).includes(name);
}

function isFire(value: string): value is Fire {
  return (FIRES as readonly string[]).includes(value);
}

function isFaultTarget(value: string): value is FaultTarget {
  return (FAULT_TARGETS as readonly string[]).includes(value);
}

/** Dotted numbers only ('0.9.0', '99'): what X-App-Version and minAppVersion carry. */
function isVersion(value: string): boolean {
  return /^\d+(\.\d+)*$/.test(value);
}

/**
 * Parses the spec; an empty or missing spec means every fault off. Without `on=` the faults
 * touch `defaultTarget`: the pay POST in the student app, the order POST on the till.
 */
export function parseFaultSpec(
  text: string | null | undefined,
  defaultTarget: FaultTarget = 'pay',
): FaultSpec {
  const settings = createFaultSettings();
  let target = defaultTarget;
  const problems: string[] = [];
  for (const part of (text ?? '').split(',')) {
    const pair = part.trim();
    if (pair === '') continue;
    const [name = '', value = ''] = pair.split('=', 2).map((s) => s.trim());
    if (name === 'on' && isFaultTarget(value)) {
      target = value;
    } else if (name === 'latencyMs' && /^\d+$/.test(value)) {
      settings.latencyMs = Number(value);
    } else if (isFireName(name) && isFire(value)) {
      settings[name] = value;
    } else if (name === 'appVersion' && isVersion(value)) {
      settings.appVersion = value;
    } else if (name === 'paymentsEnabled' && (value === 'true' || value === 'false')) {
      settings.paymentsEnabled = value === 'true';
    } else if (name === 'minAppVersion' && isVersion(value)) {
      settings.minAppVersion = value;
    } else {
      problems.push(pair);
    }
  }
  return { settings, target, problems };
}

/**
 * The opposite of parseFaultSpec: the current switches as one line, e.g.
 * "on=pay,loseAfter=once,duplicate=always". Only what is on, so the line stays short; the
 * target always, so the line alone says where the faults apply. Copied into the journal, or
 * into EXPO_PUBLIC_FAULTS to start the next session with the same faults.
 */
export function formatFaultSpec(settings: FaultSettings, target: FaultTarget): string {
  const parts = [`on=${target}`];
  if (settings.latencyMs > 0) parts.push(`latencyMs=${settings.latencyMs}`);
  for (const name of FIRE_NAMES) {
    if (settings[name] !== 'off') parts.push(`${name}=${settings[name]}`);
  }
  // The whole-app switches last, each only when it differs from "the real value".
  if (settings.appVersion !== '') parts.push(`appVersion=${settings.appVersion}`);
  if (settings.paymentsEnabled !== null) {
    parts.push(`paymentsEnabled=${String(settings.paymentsEnabled)}`);
  }
  if (settings.minAppVersion !== '') parts.push(`minAppVersion=${settings.minAppVersion}`);
  return parts.join(',');
}

/** True when at least one switch would change a request (the apps warn in the log then). */
export function isAnyFaultOn(settings: FaultSettings): boolean {
  return (
    settings.latencyMs > 0 ||
    FIRE_NAMES.some((name) => settings[name] !== 'off') ||
    settings.appVersion !== '' ||
    settings.paymentsEnabled !== null ||
    settings.minAppVersion !== ''
  );
}

/** True for the requests `target` names. Matched on the URL text: RN's URL class is incomplete. */
export function matchesTarget(target: FaultTarget, method: string, url: string): boolean {
  switch (target) {
    case 'pay':
      return method === 'POST' && /\/orders\/[^/?#]+\/payments([?#]|$)/.test(url);
    case 'paymentRead':
      return method === 'GET' && /\/payments\/[^/?#]+([?#]|$)/.test(url);
    case 'order':
      return method === 'POST' && /\/orders([?#]|$)/.test(url);
    case 'orderRead':
      return method === 'GET' && /\/orders\/[^/?#]+([?#]|$)/.test(url);
    case 'refund':
      return method === 'POST' && /\/payments\/[^/?#]+\/refunds([?#]|$)/.test(url);
    case 'all':
      // The middleware already ignores every other server (its baseUrl check).
      return true;
  }
}
