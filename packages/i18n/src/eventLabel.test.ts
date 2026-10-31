import { describe, expect, it } from 'vitest';
import de from './de.json';
import en from './en.json';
import { eventLabelKey, PAYMENT_EVENT_TYPES } from './eventLabel';

/** The text at a dotted key ('detail.event.refund_failed'), or undefined. */
function textAt(resource: object, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        typeof node === 'object' && node !== null
          ? (node as Record<string, unknown>)[part]
          : undefined,
      resource,
    );
}

describe('eventLabelKey', () => {
  it.each(PAYMENT_EVENT_TYPES)('has a text for %s in both languages', (type) => {
    const key = eventLabelKey(type);
    expect(key).toBe(`detail.event.${type}`);
    expect(typeof textAt(de, key ?? '')).toBe('string');
    expect(typeof textAt(en, key ?? '')).toBe('string');
  });

  it.each(['payment_disputed', '', 'toString', '__proto__'])(
    'returns null for a kind it does not know: %j',
    (type) => {
      expect(eventLabelKey(type)).toBeNull();
    },
  );
});
