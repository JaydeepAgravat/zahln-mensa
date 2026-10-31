import { describe, expect, it } from 'vitest';
import {
  exportReducer,
  IDLE,
  shouldAnnounceProgress,
  type ExportEvent,
  type ExportState,
} from './exportState';

const run = (events: ExportEvent[], from: ExportState = IDLE) => events.reduce(exportReducer, from);
const running = { kind: 'running', pages: 0, rows: 0, announcedPages: 0, announcedRows: 0 };

describe('shouldAnnounceProgress', () => {
  it('every 5th page, never page 0', () => {
    const pages = Array.from({ length: 31 }, (_, i) => i);
    expect(pages.filter(shouldAnnounceProgress)).toEqual([5, 10, 15, 20, 25, 30]);
  });

  it('a 30-page walk is announced 6 times, not 30', () => {
    const announced = new Set<number>();
    let state = run([{ type: 'start' }]);
    for (let page = 1; page <= 30; page += 1) {
      state = exportReducer(state, { type: 'progress', pages: page, rows: page * 200 });
      if (state.kind === 'running' && state.announcedPages > 0) announced.add(state.announcedPages);
    }
    expect([...announced]).toEqual([5, 10, 15, 20, 25, 30]);
  });
});

describe('exportReducer', () => {
  it('start → running from page 0', () => {
    expect(run([{ type: 'start' }])).toEqual(running);
  });

  it('progress counts every page; the announced numbers move only every 5th', () => {
    const steps: ExportEvent[] = [{ type: 'start' }];
    for (let page = 1; page <= 7; page += 1) {
      steps.push({ type: 'progress', pages: page, rows: page * 200 });
    }
    expect(run(steps)).toEqual({
      kind: 'running',
      pages: 7,
      rows: 1400,
      announcedPages: 5,
      announcedRows: 1000,
    });
  });

  it('finish → done with the rows and the file name', () => {
    expect(
      run([
        { type: 'start' },
        { type: 'progress', pages: 1, rows: 64 },
        { type: 'finish', rows: 64, filename: 'mensa-payments_2026-10-31.csv' },
      ]),
    ).toEqual({ kind: 'done', rows: 64, filename: 'mensa-payments_2026-10-31.csv' });
  });

  it('cancel → cancelled; fail → failed with the error', () => {
    expect(run([{ type: 'start' }, { type: 'cancel' }])).toEqual({ kind: 'cancelled' });
    const error = new Error('503');
    expect(run([{ type: 'start' }, { type: 'fail', error }])).toEqual({ kind: 'failed', error });
  });

  it('a late progress after cancel does not bring "running" back', () => {
    expect(
      run([{ type: 'start' }, { type: 'cancel' }, { type: 'progress', pages: 2, rows: 400 }]),
    ).toEqual({ kind: 'cancelled' });
  });

  it('finish, cancel and fail outside a walk change nothing', () => {
    const done: ExportState = { kind: 'done', rows: 1, filename: 'a.csv' };
    expect(exportReducer(IDLE, { type: 'finish', rows: 1, filename: 'a.csv' })).toBe(IDLE);
    expect(exportReducer(IDLE, { type: 'cancel' })).toBe(IDLE);
    expect(exportReducer(done, { type: 'fail', error: null })).toBe(done);
  });

  it('a second start while running keeps the running walk', () => {
    const state = run([{ type: 'start' }, { type: 'progress', pages: 3, rows: 600 }]);
    expect(exportReducer(state, { type: 'start' })).toBe(state);
  });

  it('start again after done, cancelled or failed begins from page 0', () => {
    for (const from of [
      { kind: 'done', rows: 1, filename: 'a.csv' },
      { kind: 'cancelled' },
      { kind: 'failed', error: null },
    ] as ExportState[]) {
      expect(exportReducer(from, { type: 'start' })).toEqual(running);
    }
  });

  it('reset → idle from anywhere (a new search)', () => {
    expect(run([{ type: 'start' }, { type: 'reset' }])).toBe(IDLE);
    expect(exportReducer({ kind: 'cancelled' }, { type: 'reset' })).toBe(IDLE);
  });
});
