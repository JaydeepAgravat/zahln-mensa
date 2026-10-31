// /totals: the daily totals per mensa and per till (S7). S6 draws the title and what the page
// will show, so the navigation and the route guard can be tried end to end.
import { useTranslation } from '@mensa/i18n';
import styles from './Page.module.css';

export function TotalsPage() {
  const { t } = useTranslation();
  return (
    <div className={styles.page}>
      <h1>{t('dashboard.totals.title')}</h1>
      <p className={styles.intro}>{t('dashboard.totals.intro')}</p>
    </div>
  );
}
