import { describe, expect, it } from 'vitest';
import { backTarget, DEFAULT_BACK, detailLinkState } from './backLink';

describe('detailLinkState', () => {
  it('remembers the search with its filters and its own state', () => {
    expect(
      detailLinkState({
        pathname: '/payments',
        search: '?q=usr_student&status=declined',
        state: { searchAll: true },
      }),
    ).toEqual({
      from: {
        pathname: '/payments',
        search: '?q=usr_student&status=declined',
        state: { searchAll: true },
      },
    });
  });

  it('remembers the attention list', () => {
    expect(detailLinkState({ pathname: '/attention', search: '', state: null })).toEqual({
      from: { pathname: '/attention', search: '', state: null },
    });
  });

  it('is null on a page that is not a list', () => {
    expect(detailLinkState({ pathname: '/totals', search: '', state: null })).toBeNull();
  });
});

describe('backTarget', () => {
  it('goes back to the list with its query and state (round trip)', () => {
    const state = detailLinkState({
      pathname: '/payments',
      search: '?mensaId=mensa_nord&tillId=till_nord_1',
      state: { searchAll: true },
    });
    expect(backTarget(state)).toEqual({
      to: '/payments?mensaId=mensa_nord&tillId=till_nord_1',
      state: { searchAll: true },
    });
    expect(
      backTarget(detailLinkState({ pathname: '/attention', search: '', state: null })),
    ).toEqual({ to: '/attention', state: null });
  });

  it.each([
    ['no state (a pasted link)', null],
    ['undefined', undefined],
    ['a string', 'from'],
    ['another shape', { searchAll: true }],
    ['from without a path', { from: {} }],
    ['a path that is not a list', { from: { pathname: '/totals', search: '' } }],
    ['another site', { from: { pathname: 'https://example.com', search: '' } }],
    ['a protocol-relative path', { from: { pathname: '//example.com', search: '' } }],
  ])('falls back to the search for %s', (_, state) => {
    expect(backTarget(state)).toEqual(DEFAULT_BACK);
  });

  it('drops a query that is not one', () => {
    expect(backTarget({ from: { pathname: '/payments', search: '/../totals' } })).toEqual({
      to: '/payments',
      state: null,
    });
  });
});
