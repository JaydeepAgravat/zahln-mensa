// The CSV export's states as a pure reducer, tested in Node (exportState.test.ts). The hook
// (useCsvExport.ts) does the walk and the download and only reports what happened here.
//
//   idle ──start──▶ running {pages, rows} ──finish──▶ done {rows, filename}
//                      │  ▲ progress           ├──cancel──▶ cancelled
//                      └──┘                    └──fail────▶ failed {error}
//   done / cancelled / failed ──start──▶ running (again, from page 1)
//   any ──reset──▶ idle (a new search: the old outcome no longer describes it)
//
// Events that do not fit the state are ignored instead of throwing: a late "progress" from a
// walk that was just cancelled must not bring "running" back.

/** What the export is doing. */
export type ExportState =
  | { kind: 'idle' }
  | {
      kind: 'running';
      pages: number;
      rows: number;
      /** The pages count last said to screen readers (shouldAnnounceProgress), 0 for none. */
      announcedPages: number;
      /** The rows count at that moment. */
      announcedRows: number;
    }
  | { kind: 'done'; rows: number; filename: string }
  | { kind: 'cancelled' }
  | { kind: 'failed'; error: unknown };

export type ExportEvent =
  | { type: 'start' }
  | { type: 'progress'; pages: number; rows: number }
  | { type: 'finish'; rows: number; filename: string }
  | { type: 'cancel' }
  | { type: 'fail'; error: unknown }
  | { type: 'reset' };

export const IDLE: ExportState = { kind: 'idle' };

/** Say the progress aloud every this many pages. */
export const ANNOUNCE_EVERY_PAGES = 5;

/**
 * True when a screen reader should hear the progress after `pages` pages: every 5th page. A
 * "search all" walk is about 30 pages in a few seconds; a polite live region that changed on
 * every page would queue 30 sentences, and the user would still hear "page 12" long after the
 * file is saved. Six updates say it is moving; the finish has its own sentence.
 */
export function shouldAnnounceProgress(pages: number): boolean {
  return pages > 0 && pages % ANNOUNCE_EVERY_PAGES === 0;
}

export function exportReducer(state: ExportState, event: ExportEvent): ExportState {
  switch (event.type) {
    case 'start':
      // A second start while one runs is the hook's bug, not a new walk: keep the running one.
      return state.kind === 'running'
        ? state
        : { kind: 'running', pages: 0, rows: 0, announcedPages: 0, announcedRows: 0 };
    case 'progress': {
      if (state.kind !== 'running') return state;
      const announce = shouldAnnounceProgress(event.pages);
      return {
        kind: 'running',
        pages: event.pages,
        rows: event.rows,
        announcedPages: announce ? event.pages : state.announcedPages,
        announcedRows: announce ? event.rows : state.announcedRows,
      };
    }
    case 'finish':
      return state.kind === 'running'
        ? { kind: 'done', rows: event.rows, filename: event.filename }
        : state;
    case 'cancel':
      return state.kind === 'running' ? { kind: 'cancelled' } : state;
    case 'fail':
      return state.kind === 'running' ? { kind: 'failed', error: event.error } : state;
    case 'reset':
      return IDLE;
  }
}
