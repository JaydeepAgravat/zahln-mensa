import { mergeNewest } from '@mensa/domain';
import { describe, expect, it } from 'vitest';
import { keepNewest } from './keepNewest';

interface Doc {
  id: string;
  version: number;
  status: string;
  lines: { name: string }[];
}

const doc = (version: number, status: string): Doc => ({
  id: 'pay_1',
  version,
  status,
  lines: [{ name: 'Kaffee' }],
});

const share = keepNewest<Doc>(mergeNewest);

describe('keepNewest', () => {
  it('takes the first read as it is', () => {
    const first = doc(1, 'pending');
    expect(share(undefined, first)).toBe(first);
  });

  it('keeps what is on screen when an older version arrives (a lagging replica)', () => {
    const shown = doc(3, 'confirmed');
    expect(share(shown, doc(2, 'pending'))).toBe(shown);
  });

  it('takes a newer version, and keeps the unchanged parts as the same objects', () => {
    const shown = doc(1, 'pending');
    const next = share(shown, doc(2, 'confirmed')) as Doc;
    expect(next.status).toBe('confirmed');
    expect(next.lines).toBe(shown.lines);
  });

  it('returns the old object for a read that changed nothing, so nothing re-renders', () => {
    const shown = doc(2, 'confirmed');
    expect(share(shown, doc(2, 'confirmed'))).toBe(shown);
  });

  it('uses the merge it is given (here: the page-wise one would plug in the same way)', () => {
    const calls: [Doc | undefined, Doc][] = [];
    const spy = keepNewest<Doc>((previous, next) => {
      calls.push([previous, next]);
      return next;
    });
    const shown = doc(1, 'pending');
    const next = doc(2, 'confirmed');
    spy(shown, next);
    expect(calls).toEqual([[shown, next]]);
  });
});
