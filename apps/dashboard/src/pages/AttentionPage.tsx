// /attention: the payments the server says need a person, with the reasons as chips, polled
// every 15 s while the tab is visible.
//
// Read-only, like the whole dashboard: finance sees what is stuck and follows it up outside
// this app (the till refunds, support talks to the bank). The list is the server's judgement
// (needsAttention=true); the page adds no rules of its own (payments/attention.ts).
import { paymentsQuery, type PaymentPage } from '@mensa/api';
import { formatBerlinTime, pickLanguage, useTranslation } from '@mensa/i18n';
import { replaceEqualDeep, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { api, serverClock } from '../api';
import { Button } from '../components/Button';
import { StateMessage } from '../components/StateMessage';
import {
  ATTENTION_FILTERS,
  ATTENTION_REFETCH_MS,
  ATTENTION_STALE_MS,
  shouldAnnounceCount,
} from '../payments/attention';
import { mergePaymentPage } from '../payments/pages';
import { PaymentsTable } from '../payments/PaymentsTable';
import { loadErrorSentence } from './loadError';
import styles from './Page.module.css';
import local from './PaymentsPage.module.css';

export function AttentionPage() {
  const { t, i18n } = useTranslation();
  const language = pickLanguage([i18n.resolvedLanguage ?? i18n.language]);

  const query = useQuery({
    ...paymentsQuery(api, ATTENTION_FILTERS),
    refetchInterval: ATTENTION_REFETCH_MS,
    staleTime: ATTENTION_STALE_MS,
    // Every read goes through the per-row version guard (higher version wins per payment), then
    // TanStack's default sharing, so rows that did not change keep their object. TanStack types
    // both arguments `unknown` (the option is shared by every query); for this query they can
    // only be its own page, or undefined before the first read.
    structuralSharing: (oldData, newData) =>
      replaceEqualDeep(
        oldData,
        mergePaymentPage(oldData as PaymentPage | undefined, newData as PaymentPage),
      ),
  });

  const count = query.data?.items.length ?? 0;
  const heading = t('dashboard.attention.heading', { count });

  // The live region speaks only when the count changed between two reads (not on the first,
  // not on a poll that brought the same count). State adjusted during render, as on the totals
  // page: React's pattern for "remember the previous value", no effect.
  const [shownCount, setShownCount] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState('');
  if (query.data !== undefined && shownCount !== count) {
    if (shouldAnnounceCount(shownCount, count)) setAnnouncement(heading);
    setShownCount(count);
  }

  // "HH:MM" in Berlin of the moment the shown answer arrived (device time + the server offset).
  const answeredAt = formatBerlinTime(
    new Date(query.dataUpdatedAt + serverClock.offsetMs()).toISOString(),
  );
  const headingId = useId();

  const retry = (
    <Button variant="outlined" icon="refresh" onClick={() => void query.refetch()}>
      {t('common.retry')}
    </Button>
  );

  return (
    <div className={styles.page}>
      <h1>{t('dashboard.attention.title')}</h1>
      <p className={styles.intro}>{t('dashboard.attention.intro')}</p>

      {/* Polite, always in the DOM, so a change of its text is announced. */}
      <p role="status" className="visually-hidden">
        {announcement}
      </p>

      <section aria-labelledby={headingId} aria-busy={query.isPending} className={local.results}>
        {query.data === undefined ? (
          query.isError ? (
            <StateMessage
              icon="error"
              tone="error"
              message={`${t('dashboard.attention.error.load')} ${loadErrorSentence(query.error, t)}`}
              action={retry}
            />
          ) : (
            <p id={headingId} className={local.muted}>
              {t('dashboard.attention.loading')}
            </p>
          )
        ) : (
          <>
            <h2 id={headingId}>{heading}</h2>
            {query.isError && (
              // A poll failed: the last good list stays, with the time it is from.
              <StateMessage
                icon="error"
                tone="error"
                message={`${loadErrorSentence(query.error, t)} ${t('dashboard.attention.error.stale', { time: answeredAt })}`}
                action={retry}
              />
            )}
            {query.data.nextCursor !== null && (
              <StateMessage icon="error-outline" message={t('dashboard.attention.more')} />
            )}
            {count === 0 ? (
              <StateMessage icon="check-circle" message={t('dashboard.attention.empty')} />
            ) : (
              <PaymentsTable
                caption={t('dashboard.attention.caption')}
                payments={query.data.items}
                language={language}
              />
            )}
            <p className={local.muted}>
              {t('dashboard.attention.checkedAt', { time: answeredAt })}
            </p>
          </>
        )}
      </section>
    </div>
  );
}
