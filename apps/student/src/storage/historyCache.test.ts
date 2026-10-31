import { cents } from '@mensa/domain';
import { memoryKeyValue } from '@mensa/ui/storage';
import { describe, expect, it } from 'vitest';
import type { HistoryPage } from '../history/pages';
import { HISTORY_KEY, mmkvHistoryCache, parseCachedHistory } from './historyCache';

const page: HistoryPage = {
  items: [
    {
      id: 'pay_1',
      status: 'pending',
      amountCents: cents(820),
      createdAt: '2026-10-30T08:36:49.274Z',
      version: 1,
      mensa: { name: 'Mensa am Campus' },
      needsAttention: false,
    },
  ],
  nextCursor: 'cursor_2',
};

describe('mmkvHistoryCache', () => {
  it('reads back the page with the time it was saved', () => {
    const cache = mmkvHistoryCache(memoryKeyValue(), () => 1_000);
    cache.write('student', page);
    expect(cache.read('student')).toEqual({ savedAt: 1_000, page });
  });

  it("does not show one user's page to another", () => {
    const cache = mmkvHistoryCache(memoryKeyValue());
    cache.write('student', page);
    expect(cache.read('staff')).toBeNull();
  });

  it('replaces the page on write, and forgets it on clear', () => {
    let now = 1_000;
    const cache = mmkvHistoryCache(memoryKeyValue(), () => now);
    cache.write('student', page);
    now = 2_000;
    cache.write('student', { items: [], nextCursor: null });
    expect(cache.read('student')).toEqual({
      savedAt: 2_000,
      page: { items: [], nextCursor: null },
    });
    cache.clear();
    expect(cache.read('student')).toBeNull();
  });

  it('survives a restart: a new cache on the same storage reads the old page', () => {
    const storage = memoryKeyValue();
    mmkvHistoryCache(storage, () => 1_000).write('student', page);
    expect(mmkvHistoryCache(storage).read('student')?.page).toEqual(page);
  });
});

describe('parseCachedHistory', () => {
  const valid = { owner: 'student', savedAt: 1_000, page };
  const text = (value: unknown) => JSON.stringify(value);
  const withRow = (change: Record<string, unknown>) =>
    text({ ...valid, page: { ...page, items: [{ ...page.items[0], ...change }] } });

  it('accepts a complete value', () => {
    expect(parseCachedHistory(text(valid))).toEqual(valid);
  });

  it('accepts the last page (no next cursor) and an empty page', () => {
    const last = { ...valid, page: { items: [], nextCursor: null } };
    expect(parseCachedHistory(text(last))).toEqual(last);
  });

  it.each([
    ['nothing stored', undefined],
    ['broken JSON', '{"owner":'],
    ['JSON null', 'null'],
    ['no owner', text({ savedAt: 1, page })],
    ['savedAt as text', text({ ...valid, savedAt: '1000' })],
    ['items not a list', text({ ...valid, page: { items: {}, nextCursor: null } })],
    ['a numeric cursor', text({ ...valid, page: { ...page, nextCursor: 2 } })],
    ['an unknown status', withRow({ status: 'paid' })],
    ['amount as text', withRow({ amountCents: '820' })],
    ['a fractional amount', withRow({ amountCents: 8.2 })],
    ['a negative amount', withRow({ amountCents: -1 })],
    ['a numeric id', withRow({ id: 7 })],
    ['an empty id', withRow({ id: '' })],
    ['a date that is not a date', withRow({ createdAt: 'yesterday' })],
    ['no version', withRow({ version: undefined })],
    ['no mensa', withRow({ mensa: null })],
    ['no needsAttention (saved by an older app version)', withRow({ needsAttention: undefined })],
    ['needsAttention as text', withRow({ needsAttention: 'false' })],
  ])('reads null for %s', (_name, stored) => {
    expect(parseCachedHistory(stored)).toBeNull();
  });

  it('keeps a flagged row flagged', () => {
    expect(
      parseCachedHistory(withRow({ needsAttention: true }))?.page.items[0]?.needsAttention,
    ).toBe(true);
  });

  it('drops fields it does not know (e.g. a payer name from an older app version)', () => {
    const parsed = parseCachedHistory(withRow({ payer: { displayName: 'Test Student' } }));
    expect(parsed?.page.items[0]).toEqual(page.items[0]);
  });

  it('stores under history.firstPage', () => {
    const storage = memoryKeyValue();
    mmkvHistoryCache(storage, () => 1_000).write('student', page);
    expect(parseCachedHistory(storage.getString(HISTORY_KEY))).toEqual(valid);
  });
});
