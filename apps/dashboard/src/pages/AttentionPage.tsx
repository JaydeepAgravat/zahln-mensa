// /attention: payments with needsAttention, the reasons as chips, polled every 15 s (S8).
import { useTranslation } from '@mensa/i18n';
import styles from './Page.module.css';

export function AttentionPage() {
  const { t } = useTranslation();
  return (
    <div className={styles.page}>
      <h1>{t('dashboard.attention.title')}</h1>
      <p className={styles.intro}>{t('dashboard.attention.intro')}</p>
    </div>
  );
}
