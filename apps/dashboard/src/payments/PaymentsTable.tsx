// The table of payments shared by the attention list and the search: one row per payment, in
// the order given (the server's, newest first).
//
// Columns: Time (Berlin) · Payment (the id, a link to its detail) · Mensa / till · Payer (name
// and price group) · Amount · Status (chip) · Attention (the reason chips, empty when none).
// The payment id is the row header (<th scope="row">), so a screen reader moving along a row
// says which payment a cell belongs to ("pay_25e1…, Amount, 4,10 €"); the time comes first
// only for reading order. That is why the web needs no row-label helper like the phone's
// (labels.ts there writes one sentence per row for TalkBack): the table's own semantics carry
// the row and column for every cell.
import type { Payment } from '@mensa/api';
import { cents, formatCents } from '@mensa/domain';
import { formatBerlinDateTime, moneyLocaleFor, useTranslation, type Language } from '@mensa/i18n';
import { attentionReason, paymentStatus } from '@mensa/tokens';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { StatusChip } from '../components/StatusChip';
import { Table, type Column } from '../components/Table';
import { detailLinkState } from './backLink';
import styles from './PaymentsTable.module.css';

export interface PaymentsTableProps {
  /** Names the table (visible above it, announced by screen readers). */
  caption: ReactNode;
  payments: readonly Payment[];
  language: Language;
}

/** The detail page of a payment (S9). The id is encoded: it comes from the server. */
export function paymentPath(id: string): string {
  return `/payments/${encodeURIComponent(id)}`;
}

export function PaymentsTable({ caption, payments, language }: PaymentsTableProps) {
  const { t } = useTranslation();
  const locale = moneyLocaleFor(language);
  // The list's own location rides along with each link, so the detail's "Back to the list"
  // returns here with the same filters (backLink.ts).
  const linkState = detailLinkState(useLocation());

  const columns: Column<Payment>[] = [
    {
      key: 'time',
      header: t('dashboard.paymentsTable.column.time'),
      cell: (payment) => (
        <time dateTime={payment.createdAt} className={styles.time}>
          {formatBerlinDateTime(payment.createdAt, language)}
        </time>
      ),
    },
    {
      key: 'payment',
      header: t('dashboard.paymentsTable.column.payment'),
      cell: (payment) => (
        <Link to={paymentPath(payment.id)} state={linkState} className={styles.id}>
          {payment.id}
        </Link>
      ),
    },
    {
      key: 'place',
      header: t('dashboard.paymentsTable.column.place'),
      cell: (payment) =>
        t('dashboard.paymentsTable.place', { mensa: payment.mensa.name, till: payment.till.name }),
    },
    {
      key: 'payer',
      header: t('dashboard.paymentsTable.column.payer'),
      cell: (payment) => (
        <span className={styles.payer}>
          <span>{payment.payer.displayName}</span>
          <span className={styles.group}>{t(`priceGroup.${payment.priceGroup}`)}</span>
        </span>
      ),
    },
    {
      key: 'amount',
      header: t('dashboard.paymentsTable.column.amount'),
      align: 'end',
      // cents() throws on a broken amount (3.4, -1): showing a wrong amount as money is worse
      // than the error boundary of the page.
      cell: (payment) => formatCents(cents(payment.amountCents), locale),
    },
    {
      key: 'status',
      header: t('dashboard.paymentsTable.column.status'),
      cell: (payment) => {
        const style = paymentStatus[payment.status];
        return <StatusChip status={style} label={t(style.labelKey)} />;
      },
    },
    {
      key: 'attention',
      header: t('dashboard.paymentsTable.column.attention'),
      cell: (payment) =>
        payment.attentionReasons.length === 0 ? null : (
          // A list: one payment can carry more than one reason, and a screen reader then says
          // "list, 2 items".
          <ul className={styles.reasons}>
            {payment.attentionReasons.map((reason) => {
              const style = attentionReason[reason];
              return (
                <li key={reason}>
                  <StatusChip status={style} label={t(style.labelKey)} />
                </li>
              );
            })}
          </ul>
        ),
    },
  ];

  return (
    <Table
      caption={caption}
      columns={columns}
      rows={payments}
      rowKey={(payment) => payment.id}
      rowHeader="payment"
      layout="auto"
    />
  );
}
