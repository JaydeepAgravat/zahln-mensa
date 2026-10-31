// /payments/:id: one payment with everything the server knows about it: the header (status,
// attention reasons, amount, who, where, when), the items, the refunds and the full history.
// Read-only, like the whole dashboard: finance looks, the till refunds, support follows up.
//
// GET /payments/{id} is read under ['payment', id]. Every read goes through the version guard
// (keepNewest + mergeNewest): a read from a replica that lags never takes back a refund or a
// status the page already showed. The page polls only while the server may still change the
// payment by itself (pending, or a refund pending: detailPollMs), at the pay flow's 1 s, 2 s,
// 4 s, 5 s pace; a settled payment is read once and again only on focus or a new visit.
//
// The id comes from the URL, so a link to a payment can be shared and reopened.
import { paymentQuery, type PaymentDetail, type Refund } from '@mensa/api';
import { cents, formatCents, mergeNewest, type MoneyLocale } from '@mensa/domain';
import {
  eventLabelKey,
  formatBerlinDateTime,
  formatBerlinTime,
  moneyLocaleFor,
  pickLanguage,
  useTranslation,
  type Language,
} from '@mensa/i18n';
import { attentionReason, paymentStatus, refundStatus } from '@mensa/tokens';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { api, serverClock } from '../api';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { StateMessage } from '../components/StateMessage';
import { StatusChip } from '../components/StatusChip';
import { Table, type Column } from '../components/Table';
import { backTarget } from '../payments/backLink';
import {
  DETAIL_STALE_MS,
  detailIsSettling,
  detailLoadError,
  detailPollMs,
  lineTotals,
  linesMatchAmount,
  refundAnchorId,
} from '../payments/detail';
import { keepNewest } from '../query/keepNewest';
import { loadErrorSentence } from './loadError';
import styles from './Page.module.css';
import local from './PaymentDetailPage.module.css';

/** The version guard for this query, created once (a stable function for TanStack). */
const keepNewestDetail = keepNewest<PaymentDetail>(mergeNewest);

/** Times on this page: Berlin, with seconds (two events often share a minute). */
const SECONDS = { seconds: true } as const;

export function PaymentDetailPage() {
  const { t } = useTranslation();
  // Always set on this route (/payments/:id); '' only keeps the type a plain string.
  const { id = '' } = useParams();
  const location = useLocation();
  // Read once, when the page opens: a click on a timeline link (#refund-…) is a new history
  // entry without state, and "Back to the list" must still know the list after it.
  const [back] = useState(() => backTarget(location.state));
  useDocumentTitle(id);

  return (
    <div className={[styles.page, local.page].join(' ')}>
      <Link to={back.to} state={back.state} className={local.back}>
        <Icon name="arrow-back" size={20} />
        {t('dashboard.detail.back')}
      </Link>
      {/* key: another payment gets a fresh query and fresh state, never the last one's. */}
      <Detail key={id} id={id} />
    </div>
  );
}

/**
 * "Payment pay_… · Mensa Finance Dashboard" in the tab while the page is open, so a row of
 * tabs (or the browser's history) says which payment each one is; the app's own title again
 * when the page closes.
 */
function useDocumentTitle(id: string): void {
  const { t } = useTranslation();
  const app = t('dashboard.title');
  const title = t('dashboard.detail.documentTitle', { id, app });
  useEffect(() => {
    document.title = title;
    return () => {
      document.title = app;
    };
  }, [title, app]);
}

function Detail({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const language = pickLanguage([i18n.resolvedLanguage ?? i18n.language]);

  const query = useQuery({
    ...paymentQuery(api, id),
    structuralSharing: keepNewestDetail,
    staleTime: DETAIL_STALE_MS,
    // Called again after every read. dataUpdateCount + errorUpdateCount - 1 is the number of
    // reads since the first, so the pace slows 1 s → 2 s → 4 s → 5 s and stays there.
    refetchInterval: (polled) =>
      detailPollMs(
        polled.state.data,
        polled.state.dataUpdateCount + polled.state.errorUpdateCount - 1,
      ),
  });

  // "HH:MM" in Berlin of the moment the shown answer arrived (device time + the server offset).
  const answeredAt = formatBerlinTime(
    new Date(query.dataUpdatedAt + serverClock.offsetMs()).toISOString(),
  );
  const retry = (
    <Button
      variant="outlined"
      icon="refresh"
      disabled={query.isFetching}
      onClick={() => void query.refetch()}
    >
      {t('common.retry')}
    </Button>
  );

  if (query.data === undefined) {
    return (
      <>
        <Heading id={id} />
        {query.isError ? (
          <LoadFailed id={id} error={query.error} retry={retry} />
        ) : (
          <p className={local.muted} role="status">
            {t('dashboard.detail.loading')}
          </p>
        )}
      </>
    );
  }

  const detail = query.data;
  return (
    <>
      {query.isError && (
        // A later read failed: the last good payment stays, with the time it is from.
        <StateMessage
          icon="error"
          tone="error"
          message={`${loadErrorSentence(query.error, t)} ${t('dashboard.detail.error.stale', { time: answeredAt })}`}
          action={retry}
        />
      )}
      <Header detail={detail} language={language} />
      {detailIsSettling(detail) && (
        <p className={local.muted}>{t('dashboard.detail.checkedAt', { time: answeredAt })}</p>
      )}
      <Items detail={detail} language={language} />
      <Refunds detail={detail} language={language} />
      <Timeline detail={detail} language={language} />
    </>
  );
}

/** The page title: the word "Payment" above the id, which is the <h1> (selectable text). */
function Heading({ id }: { id: string }) {
  const { t } = useTranslation();
  return (
    <div className={local.heading}>
      <p className={local.eyebrow}>{t('dashboard.detail.eyebrow')}</p>
      <h1 className={local.id}>{id}</h1>
    </div>
  );
}

/** Why there is no payment to show: not found, not allowed, or a failed read (retry). */
function LoadFailed({ id, error, retry }: { id: string; error: unknown; retry: ReactNode }) {
  const { t } = useTranslation();
  switch (detailLoadError(error)) {
    case 'notFound':
      return (
        <StateMessage
          icon="search-off"
          tone="error"
          message={t('dashboard.detail.notFound')}
          hint={t('dashboard.detail.notFoundHint', { id })}
        />
      );
    case 'forbidden':
      return <StateMessage icon="lock" tone="error" message={t('dashboard.detail.forbidden')} />;
    case 'other':
      return (
        <StateMessage
          icon="error"
          tone="error"
          message={`${t('dashboard.detail.error.load')} ${loadErrorSentence(error, t)}`}
          action={retry}
        />
      );
  }
}

/** Server cents as money text; cents() throws on a broken amount (the page's error boundary). */
function money(value: number, locale: MoneyLocale): string {
  return formatCents(cents(value), locale);
}

interface ViewProps {
  detail: PaymentDetail;
  language: Language;
}

/** The header card: id, chips, the amount, and the facts as a description list. */
function Header({ detail, language }: ViewProps) {
  const { t } = useTranslation();
  const locale = moneyLocaleFor(language);
  const status = paymentStatus[detail.status];
  const facts: [string, ReactNode][] = [
    [
      t('dashboard.detail.payer'),
      t('dashboard.detail.payerValue', {
        group: t(`priceGroup.${detail.priceGroup}`),
        name: detail.payer.displayName,
      }),
    ],
    [
      t('dashboard.detail.place'),
      t('dashboard.paymentsTable.place', { mensa: detail.mensa.name, till: detail.till.name }),
    ],
    [t('dashboard.detail.order'), <code className={local.code}>{detail.orderId}</code>],
    [t('dashboard.detail.created'), <DateTime iso={detail.createdAt} language={language} />],
    [t('dashboard.detail.updated'), <DateTime iso={detail.updatedAt} language={language} />],
  ];

  return (
    <div className={local.card}>
      <Heading id={detail.id} />
      {/* A list: the status and any attention reasons, each a chip with icon and word. */}
      <ul className={local.chips}>
        <li>
          <StatusChip status={status} label={t(status.labelKey)} />
        </li>
        {detail.attentionReasons.map((reason) => {
          const style = attentionReason[reason];
          return (
            <li key={reason}>
              <StatusChip status={style} label={t(style.labelKey)} />
            </li>
          );
        })}
      </ul>
      <p className={local.amount}>{money(detail.amountCents, locale)}</p>
      <dl className={local.facts} aria-label={t('dashboard.detail.facts')}>
        {facts.map(([label, value]) => (
          <div key={label} className={local.fact}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function DateTime({ iso, language }: { iso: string; language: Language }) {
  return (
    <time dateTime={iso} className={local.time}>
      {formatBerlinDateTime(iso, language, SECONDS)}
    </time>
  );
}

/** A <section> named by its visible <h2>, so it shows up in a screen reader's landmarks. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={local.section}>
      <h2 id={headingId}>{title}</h2>
      {children}
    </section>
  );
}

/** One row of the items table; the footer row is the server's amount. */
interface ItemRow {
  key: string;
  name: string;
  quantity: string;
  unitPrice: string;
  total: string;
}

function Items({ detail, language }: ViewProps) {
  const { t } = useTranslation();
  const locale = moneyLocaleFor(language);
  const totals = lineTotals(detail.items);
  const rows: ItemRow[] = totals.lines.map(({ item, total }) => ({
    key: item.itemId,
    name: item.name[language],
    quantity: String(item.quantity),
    unitPrice: money(item.unitPriceCents, locale),
    total: formatCents(total, locale),
  }));
  // The total is what the server charged, not our sum: that is what the payer paid and what
  // refunds count against. The sum only decides whether the note below is needed.
  const footer: ItemRow = {
    key: 'total',
    name: t('dashboard.detail.items.total'),
    quantity: '',
    unitPrice: '',
    total: money(detail.amountCents, locale),
  };
  const columns: Column<ItemRow>[] = [
    { key: 'item', header: t('dashboard.detail.items.column.item'), cell: (row) => row.name },
    {
      key: 'quantity',
      header: t('dashboard.detail.items.column.quantity'),
      align: 'end',
      cell: (row) => row.quantity,
    },
    {
      key: 'unitPrice',
      header: t('dashboard.detail.items.column.unitPrice'),
      align: 'end',
      cell: (row) => row.unitPrice,
    },
    {
      key: 'lineTotal',
      header: t('dashboard.detail.items.column.lineTotal'),
      align: 'end',
      cell: (row) => row.total,
    },
  ];

  return (
    <Section title={t('dashboard.detail.items.title')}>
      <Table
        caption={<span className="visually-hidden">{t('dashboard.detail.items.caption')}</span>}
        columns={columns}
        rows={rows}
        rowKey={(row) => row.key}
        footer={footer}
        layout="auto"
      />
      {!linesMatchAmount(totals, detail.amountCents) && (
        // Said, not hidden: a payment whose lines do not add up is exactly what finance must see.
        <StateMessage
          icon="error-outline"
          message={t('dashboard.detail.items.mismatch', {
            sum: formatCents(totals.sum, locale),
            amount: money(detail.amountCents, locale),
          })}
        />
      )}
    </Section>
  );
}

function Refunds({ detail, language }: ViewProps) {
  const { t } = useTranslation();
  const locale = moneyLocaleFor(language);
  const columns: Column<Refund>[] = [
    {
      key: 'refund',
      header: t('dashboard.detail.refunds.column.refund'),
      cell: (refund) => <span className={local.code}>{refund.id}</span>,
    },
    {
      key: 'amount',
      header: t('dashboard.detail.refunds.column.amount'),
      align: 'end',
      cell: (refund) => money(refund.amountCents, locale),
    },
    {
      key: 'status',
      header: t('dashboard.detail.refunds.column.status'),
      cell: (refund) => {
        const style = refundStatus[refund.status];
        return <StatusChip status={style} label={t(style.labelKey)} />;
      },
    },
    {
      key: 'reason',
      header: t('dashboard.detail.refunds.column.reason'),
      cell: (refund) =>
        refund.reason === null || refund.reason.trim() === '' ? (
          // A dash for the eye, words for a screen reader (it would say "em dash").
          <>
            <span aria-hidden="true">{t('dashboard.detail.refunds.noReason')}</span>
            <span className="visually-hidden">{t('dashboard.detail.refunds.noReasonLabel')}</span>
          </>
        ) : (
          <span className={local.reason}>{refund.reason}</span>
        ),
    },
    {
      key: 'requested',
      header: t('dashboard.detail.refunds.column.requested'),
      cell: (refund) => <DateTime iso={refund.createdAt} language={language} />,
    },
    {
      key: 'updated',
      header: t('dashboard.detail.refunds.column.updated'),
      cell: (refund) => <DateTime iso={refund.updatedAt} language={language} />,
    },
  ];

  return (
    <Section title={t('dashboard.detail.refunds.title')}>
      {detail.refunds.length === 0 ? (
        <StateMessage icon="check-circle" message={t('dashboard.detail.refunds.empty')} />
      ) : (
        <Table
          caption={<span className="visually-hidden">{t('dashboard.detail.refunds.caption')}</span>}
          columns={columns}
          rows={detail.refunds}
          rowKey={(refund) => refund.id}
          rowId={(refund) => refundAnchorId(refund.id)}
          layout="auto"
        />
      )}
      {/* The server's own figures, not a sum of the rows: it knows what is pending and what
          can still be refunded (a failed refund gives its amount back to "refundable"). */}
      <p className={local.summary}>
        {t('dashboard.detail.refunds.summary', {
          refunded: money(detail.refundedAmountCents, locale),
          pending: money(detail.pendingRefundAmountCents, locale),
          refundable: money(detail.refundableAmountCents, locale),
        })}
      </p>
    </Section>
  );
}

function Timeline({ detail, language }: ViewProps) {
  const { t } = useTranslation();
  const locale = moneyLocaleFor(language);
  const refundIds = new Set(detail.refunds.map((refund) => refund.id));

  return (
    <Section title={t('dashboard.detail.timeline.title')}>
      <p className={local.muted}>{t('dashboard.detail.timeline.intro')}</p>
      {/* An ordered list: the order IS the meaning (the server sends the events oldest first
          and the page keeps it), and a screen reader says "list, 8 items", "3 of 8". */}
      <ol className={local.timeline}>
        {detail.history.map((event, index) => {
          const key = eventLabelKey(event.type);
          // A kind this build does not know yet: the server's word rather than nothing.
          const label = key === null ? event.type : t(key);
          return (
            // Events have no id; the server never reorders them, so the index is stable.
            <li key={`${event.at}-${index}`} className={local.event}>
              <DateTime iso={event.at} language={language} />
              <span>
                {event.amountCents === null
                  ? label
                  : t('detail.eventAmount', { label, amount: money(event.amountCents, locale) })}
              </span>
              {event.refundId !== null &&
                (refundIds.has(event.refundId) ? (
                  // A plain in-page link: the browser scrolls to the row, moves the Tab
                  // position there, and :target tints it (Table.module.css).
                  <a href={`#${refundAnchorId(event.refundId)}`} className={local.code}>
                    {t('dashboard.detail.timeline.toRefund', { id: event.refundId })}
                  </a>
                ) : (
                  <span className={local.code}>
                    {t('dashboard.detail.timeline.toRefund', { id: event.refundId })}
                  </span>
                ))}
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
