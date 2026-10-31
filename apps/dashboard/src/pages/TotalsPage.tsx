// /totals?date=YYYY-MM-DD: the takings of one day in Europe/Berlin, as four summary figures and
// one table per mensa with a row per till. Every number is the server's
// (GET /reports/daily-totals); the page formats, it never adds up (see totals/totals.ts).
//
// The day lives in the URL, so it is a link, Back works and a reload keeps it (totals/date.ts).
// Today is polled once a minute while the tab is visible; a past day is fetched once
// (totals/timing.ts).
import { dailyTotalsQuery, type DailyTotals } from '@mensa/api';
import { berlinDate, cents, formatCents, shiftBerlinDate } from '@mensa/domain';
import {
  formatBerlinTime,
  moneyLocaleFor,
  pickLanguage,
  useTranslation,
  type Language,
} from '@mensa/i18n';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api, serverClock } from '../api';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { IconButton } from '../components/IconButton';
import { StateMessage } from '../components/StateMessage';
import { Table, type Column } from '../components/Table';
import { canGoForward, DATE_PARAM, dateFromParams, formatDayHeading } from '../totals/date';
import { DayInput } from '../totals/DayInput';
import { totalsQueryTiming } from '../totals/timing';
import {
  isEmptyDay,
  shouldAnnounceUpdate,
  totalsError,
  type ShownTotals,
  type TotalsError,
} from '../totals/totals';
import styles from './Page.module.css';
import local from './TotalsPage.module.css';

type Translate = ReturnType<typeof useTranslation>['t'];

/** The six figures the server reports for the day, a mensa and a till alike. */
type Figures = Pick<
  DailyTotals,
  'paymentCount' | 'grossCents' | 'refundedCents' | 'netCents' | 'pendingCount' | 'pendingCents'
>;

/** One table row: a till, or the mensa's total in the footer. */
interface Row extends Figures {
  id: string;
  name: string;
}

export function TotalsPage() {
  const { t, i18n } = useTranslation();
  const language = pickLanguage([i18n.resolvedLanguage ?? i18n.language]);
  const [params, setParams] = useSearchParams();

  // Today in Berlin by SERVER time (the clock learns it from every answer's Date header), so a
  // PC clock that is off, or set to another zone, cannot pick the wrong day. Read on every
  // render; the minute poll re-renders, so after midnight "Next day" and the date input's max
  // move on by themselves, while the page stays on the day the URL names.
  const today = berlinDate(serverClock.now());
  const date = dateFromParams(params, today);

  // A missing, invalid or future date shows today; write it into the URL so the address bar
  // says what the screen shows. `replace`: the bad URL is not kept as a history entry, so Back
  // does not bounce into it again.
  useEffect(() => {
    if (params.get(DATE_PARAM) === date) return;
    setParams(
      (current) => {
        current.set(DATE_PARAM, date);
        return current;
      },
      { replace: true },
    );
  }, [params, date, setParams]);

  const query = useQuery({
    ...dailyTotalsQuery(api, date),
    ...totalsQueryTiming(date, today),
    // While another day loads, keep the last day's numbers on screen (dimmed, with a
    // "Loading …" line) instead of a blank page that jumps when the answer comes.
    placeholderData: keepPreviousData,
  });

  // A day switch is a new history entry (push), so Back returns to the day before the click.
  // The same day again (Today on today) adds no history entry.
  const goTo = (next: string) => {
    if (next !== date) setParams({ [DATE_PARAM]: next });
  };
  const forward = canGoForward(date, today);
  const dayHeading = formatDayHeading(date, language);

  // "HH:MM" in Berlin of the moment the shown answer arrived. dataUpdatedAt is device time;
  // the clock's offset turns it into server time.
  const answeredAt = formatBerlinTime(
    new Date(query.dataUpdatedAt + serverClock.offsetMs()).toISOString(),
  );

  // The live region speaks only when the numbers of the same day changed, not on every poll:
  // a sentence every minute that says nothing new teaches people to ignore it. State is
  // adjusted during render (React's pattern for "remember the previous value"), no effect.
  const [shown, setShown] = useState<ShownTotals | null>(null);
  const [announcement, setAnnouncement] = useState('');
  if (query.data !== undefined && !query.isPlaceholderData) {
    const current = { date, data: query.data };
    if (shown?.date !== current.date || shown.data !== current.data) {
      if (shouldAnnounceUpdate(shown, current)) {
        setAnnouncement(t('dashboard.totals.updatedAt', { time: answeredAt }));
      } else if (shown?.date !== current.date) {
        // Another day: an old "Updated at" would describe the wrong numbers. Emptying the
        // region says nothing aloud.
        setAnnouncement('');
      }
      setShown(current);
    }
  }

  const dateInputId = useId();
  const summaryId = useId();
  const tablesId = useId();
  const busy = query.isPending || query.isPlaceholderData;

  return (
    <div className={styles.page}>
      <h1>{t('dashboard.totals.heading', { date: dayHeading })}</h1>
      <p className={styles.intro}>{t('dashboard.totals.intro')}</p>

      <div role="group" aria-label={t('dashboard.totals.controls')} className={local.controls}>
        <label htmlFor={dateInputId} className={local.dateLabel}>
          {t('dashboard.totals.day')}
        </label>
        <DayInput id={dateInputId} date={date} today={today} onDate={goTo} />
        <IconButton
          icon="chevron-left"
          label={t('dashboard.totals.previous')}
          onClick={() => goTo(shiftBerlinDate(date, -1))}
        />
        <IconButton
          icon="chevron-right"
          label={t('dashboard.totals.next')}
          unavailable={!forward}
          onClick={() => goTo(shiftBerlinDate(date, 1))}
        />
        <Button variant="outlined" icon="today" onClick={() => goTo(today)}>
          {t('dashboard.totals.today')}
        </Button>
      </div>

      {/* Polite: waits until the screen reader has finished what it is saying. Always in the
          DOM, so a change of its text is announced (a region inserted with text is not). */}
      <p role="status" className="visually-hidden">
        {announcement}
      </p>

      <section aria-busy={busy} className={local.results}>
        {query.data === undefined ? (
          query.isError ? (
            <StateMessage
              icon="error"
              tone="error"
              message={errorSentence(totalsError(query.error), t)}
              action={
                <Button variant="outlined" icon="refresh" onClick={() => void query.refetch()}>
                  {t('common.retry')}
                </Button>
              }
            />
          ) : (
            <p className={local.loading}>{t('dashboard.totals.loading')}</p>
          )
        ) : (
          <>
            {query.isError && (
              // A poll failed; the last good numbers stay, with the time they are from.
              <StateMessage
                icon="error"
                tone="error"
                message={`${errorSentence(totalsError(query.error), t)} ${t('dashboard.totals.error.stale', { time: answeredAt })}`}
                action={
                  <Button variant="outlined" icon="refresh" onClick={() => void query.refetch()}>
                    {t('common.retry')}
                  </Button>
                }
              />
            )}
            {query.isPlaceholderData && (
              <p className={local.loading}>
                {t('dashboard.totals.loadingDay', { date: dayHeading })}
              </p>
            )}
            <div className={query.isPlaceholderData ? local.stale : undefined}>
              <Totals
                totals={query.data}
                language={language}
                t={t}
                summaryId={summaryId}
                tablesId={tablesId}
              />
            </div>
            {date === today && !query.isPlaceholderData && (
              <p className={local.checked}>
                {t('dashboard.totals.checkedAt', { time: answeredAt })}
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}

interface TotalsProps {
  totals: DailyTotals;
  language: Language;
  t: Translate;
  summaryId: string;
  tablesId: string;
}

/** The four figures and the mensa tables for one answer. */
function Totals({ totals, language, t, summaryId, tablesId }: TotalsProps) {
  const locale = moneyLocaleFor(language);
  const money = (amount: number) => formatCents(cents(amount), locale);
  const count = new Intl.NumberFormat(language === 'de' ? 'de-DE' : 'en-GB');

  const columns: Column<Row>[] = [
    { key: 'till', header: t('dashboard.totals.column.till'), cell: (row) => row.name },
    {
      key: 'payments',
      header: t('dashboard.totals.column.payments'),
      align: 'end',
      cell: (row) => count.format(row.paymentCount),
    },
    {
      key: 'gross',
      header: t('dashboard.totals.column.gross'),
      align: 'end',
      cell: (row) => money(row.grossCents),
    },
    {
      key: 'refunded',
      header: t('dashboard.totals.column.refunded'),
      align: 'end',
      cell: (row) => money(row.refundedCents),
    },
    {
      key: 'net',
      header: t('dashboard.totals.column.net'),
      align: 'end',
      cell: (row) => money(row.netCents),
    },
    {
      key: 'pending',
      header: t('dashboard.totals.column.pending'),
      align: 'end',
      cell: (row) => money(row.pendingCents),
    },
  ];

  return (
    <div className={local.totals}>
      <section aria-labelledby={summaryId}>
        <h2 id={summaryId} className="visually-hidden">
          {t('dashboard.totals.summary')}
        </h2>
        <dl className={local.cards}>
          <Card
            label={t('dashboard.totals.gross')}
            value={money(totals.grossCents)}
            details={[t('dashboard.totals.payments', { count: totals.paymentCount })]}
          />
          <Card
            label={t('dashboard.totals.refunded')}
            value={money(totals.refundedCents)}
            details={[t('dashboard.totals.refundedHint')]}
          />
          <Card label={t('dashboard.totals.net')} value={money(totals.netCents)} />
          <Card
            variant="outlined"
            label={t('dashboard.totals.pending')}
            value={money(totals.pendingCents)}
            details={[
              t('dashboard.totals.pendingCount', { count: totals.pendingCount }),
              t('dashboard.totals.pendingHint'),
            ]}
          />
        </dl>
      </section>

      {isEmptyDay(totals) && <p className={local.empty}>{t('dashboard.totals.empty')}</p>}

      <section aria-labelledby={tablesId} className={local.tables}>
        <h2 id={tablesId}>{t('dashboard.totals.byMensa')}</h2>
        {totals.mensas.map((entry) => (
          <Table
            key={entry.mensa.id}
            caption={entry.mensa.name}
            columns={columns}
            rows={entry.tills.map((till) => ({
              ...figures(till),
              id: till.till.id,
              name: till.till.name,
            }))}
            rowKey={(row) => row.id}
            footer={{
              ...figures(entry),
              id: `${entry.mensa.id}-total`,
              name: t('dashboard.totals.mensaTotal'),
            }}
          />
        ))}
      </section>
    </div>
  );
}

/** Only the six figures, so a row does not carry the nested mensa or till objects. */
function figures(source: Figures): Figures {
  return {
    paymentCount: source.paymentCount,
    grossCents: source.grossCents,
    refundedCents: source.refundedCents,
    netCents: source.netCents,
    pendingCount: source.pendingCount,
    pendingCents: source.pendingCents,
  };
}

function errorSentence(error: TotalsError, t: Translate): string {
  switch (error.kind) {
    case 'noAccess':
      return t('dashboard.totals.error.noAccess');
    case 'offline':
      return t('dashboard.totals.error.offline');
    case 'problem':
      return `${t('dashboard.totals.error.load')} ${t('dashboard.totals.error.problem', { code: error.code })}`;
  }
}
