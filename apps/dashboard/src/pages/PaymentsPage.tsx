// /payments: the payment search with filters and cursor pagination (S8), CSV export (S10).
import { useTranslation } from '@mensa/i18n';
import styles from './Page.module.css';

export function PaymentsPage() {
  const { t } = useTranslation();
  return (
    <div className={styles.page}>
      <h1>{t('dashboard.payments.title')}</h1>
      <p className={styles.intro}>{t('dashboard.payments.intro')}</p>
    </div>
  );
}
