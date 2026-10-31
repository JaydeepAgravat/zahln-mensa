// What the CSV export is doing, under the search form: the progress while it runs, then how it
// ended. The button itself sits next to "Search" (PaymentsPage), as "Export CSV" or, while a
// walk runs, "Cancel export": one button, so the keyboard focus stays where it was.
//
// Screen readers: the visible "Page 12 · 2,400 rows" changes on every page and is NOT a live
// region. A separate, visually hidden polite region gets a sentence only every 5 pages
// (shouldAnnounceProgress), and the outcome ("64 rows exported to …", "Export cancelled") is
// read from the same region. A failure is an alert (StateMessage), read at once.
import { useTranslation } from '@mensa/i18n';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { StateMessage } from '../components/StateMessage';
import { loadErrorSentence } from '../pages/loadError';
import type { ExportState } from './exportState';
import styles from './ExportStatus.module.css';

export interface ExportStatusProps {
  state: ExportState;
  /** "Try again" after a failure: the same search, from page 1. */
  onRetry: () => void;
}

export function ExportStatus({ state, onRetry }: ExportStatusProps) {
  const { t } = useTranslation();

  // The sentence for the live region. Only the running state is hidden: the outcomes are also
  // the visible text, and one element read once is better than two copies.
  let spoken = '';
  if (state.kind === 'running' && state.announcedPages > 0) {
    spoken = t('dashboard.export.announce', {
      pages: state.announcedPages,
      count: state.announcedRows,
    });
  }

  return (
    <div className={styles.export}>
      {state.kind === 'running' && (
        <div className={styles.progress}>
          {/* No `max` and no `value`: indeterminate. With keyset pages the total is unknown
              until the last page, and a bar that guesses would jump or stall. */}
          <progress className={styles.bar} aria-label={t('dashboard.export.progressLabel')} />
          <p className={styles.text}>
            {state.pages === 0
              ? t('dashboard.export.starting')
              : t('dashboard.export.progress', { pages: state.pages, count: state.rows })}
          </p>
        </div>
      )}

      {/* Always in the DOM: a live region that appears together with its text is often not
          read at all. */}
      <div role="status" aria-live="polite">
        {state.kind === 'running' && <p className="visually-hidden">{spoken}</p>}
        {state.kind === 'done' && (
          <p className={styles.outcome}>
            <Icon name="check-circle" size={20} />
            {t('dashboard.export.done', { count: state.rows, filename: state.filename })}
          </p>
        )}
        {state.kind === 'cancelled' && (
          <p className={styles.outcome}>{t('dashboard.export.cancelled')}</p>
        )}
      </div>

      {state.kind === 'failed' && (
        <StateMessage
          icon="error"
          tone="error"
          message={`${t('dashboard.export.failed')} ${loadErrorSentence(state.error, t)}`}
          action={
            <Button variant="outlined" icon="refresh" onClick={onRetry}>
              {t('common.retry')}
            </Button>
          }
        />
      )}
    </div>
  );
}
