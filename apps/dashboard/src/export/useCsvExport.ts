// The CSV export on the payments page: starts the walk, follows it, saves the file, cancels.
// The decisions are pure and tested in Node: the states (exportState.ts), the walk
// (exportPayments.ts) and the text (csv.ts). This hook only connects them to React and the
// browser, which Node cannot test (Blob URLs, a download).
import type { PaymentFilters } from '@mensa/api';
import { pickLanguage, useTranslation } from '@mensa/i18n';
import { useEffect, useReducer, useRef, useState } from 'react';
import { api } from '../api';
import { CSV_DIALECTS, csvDocument, csvHeader, paymentRow, type Translate } from './csv';
import { exportPayments } from './exportPayments';
import { exportReducer, IDLE, type ExportState } from './exportState';

export interface CsvExport {
  state: ExportState;
  /** Walks every page of `filters` and saves the file as `filename`. */
  start: (filters: PaymentFilters, filename: string) => void;
  /** Stops the walk: the request in flight is aborted, no file is saved. */
  cancel: () => void;
}

/**
 * Saves `text` as a download. The browser has no "save this string" call, so: a Blob (the
 * bytes in memory), an object URL for it (blob:http://…, valid only in this page), and a click
 * on a hidden <a download> pointing there. The URL is revoked after a tick, which frees the
 * Blob; revoking in the same tick can cancel the download in some browsers before it began.
 */
export function saveTextFile(text: string, filename: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 0);
}

/**
 * The export of one search. `searchKey` names the submitted search: when it changes (a new
 * search, Clear, Back) a running walk is aborted and the last outcome is forgotten. Leaving the
 * page aborts it too.
 */
export function useCsvExport(searchKey: string): CsvExport {
  const { i18n } = useTranslation();
  const [state, dispatch] = useReducer(exportReducer, IDLE);
  // The running walk's controller; null when none runs. A ref: changing it must not render.
  const walk = useRef<AbortController | null>(null);

  // A new search: forget the outcome of the old one ("64 rows exported" would describe a file
  // of a different search). State adjusted during render, React's pattern, no effect.
  const [shownKey, setShownKey] = useState(searchKey);
  if (shownKey !== searchKey) {
    setShownKey(searchKey);
    dispatch({ type: 'reset' });
  }

  // A new search or leaving the page: abort the walk in flight. Cleared first, so the walk's
  // own catch sees that it was replaced and stays silent (no "cancelled" for a search the user
  // has left).
  useEffect(
    () => () => {
      const running = walk.current;
      walk.current = null;
      running?.abort();
    },
    [searchKey],
  );

  function start(filters: PaymentFilters, filename: string): void {
    if (walk.current !== null) return;
    const controller = new AbortController();
    walk.current = controller;
    // The language at the start decides words AND dialect for the whole file, even if the
    // switch is pressed mid-walk: a file must not mix "3,40" with "Staff".
    const language = pickLanguage([i18n.resolvedLanguage ?? i18n.language]);
    const t: Translate = i18n.getFixedT(language);
    dispatch({ type: 'start' });

    void (async () => {
      try {
        const payments = await exportPayments({
          api,
          filters,
          signal: controller.signal,
          onProgress: (progress) => {
            if (walk.current === controller) dispatch({ type: 'progress', ...progress });
          },
        });
        if (walk.current !== controller) return;
        // Inside the try: paymentRow refuses a broken amount, and that must end as "failed",
        // not as a file with a wrong number or a spinner that never stops.
        const rows = payments.map((payment) => paymentRow(payment, language, t));
        saveTextFile(
          csvDocument(csvHeader(t), rows, CSV_DIALECTS[language]),
          filename,
          'text/csv;charset=utf-8',
        );
        walk.current = null;
        dispatch({ type: 'finish', rows: rows.length, filename });
      } catch (error) {
        // Replaced by a new search, or the page was left: nothing to say.
        if (walk.current !== controller) return;
        walk.current = null;
        dispatch(controller.signal.aborted ? { type: 'cancel' } : { type: 'fail', error });
      }
    })();
  }

  function cancel(): void {
    // Not cleared here: the walk's catch must still recognise itself and say "cancelled".
    walk.current?.abort();
  }

  return { state, start, cancel };
}
