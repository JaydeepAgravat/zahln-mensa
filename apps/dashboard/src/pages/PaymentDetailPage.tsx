// /payments/:id: one payment with its items, refunds and history (S9). The id comes from the
// URL, so a link to a payment can be shared and reopened.
import { useTranslation } from '@mensa/i18n';
import { useParams } from 'react-router';
import styles from './Page.module.css';

export function PaymentDetailPage() {
  const { t } = useTranslation();
  // Always set on this route (/payments/:id); '' only keeps the type a plain string.
  const { id = '' } = useParams();
  return (
    <div className={styles.page}>
      <h1>{t('dashboard.payment.title', { id })}</h1>
      <p className={styles.intro}>{t('dashboard.payment.intro')}</p>
    </div>
  );
}
