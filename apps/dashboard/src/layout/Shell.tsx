// The frame around every signed-in page: a skip link, the header (app name, navigation,
// language, who is signed in, sign out) and <main>, where react-router puts the page
// (<Outlet />). S7 to S9 only fill the pages; the frame stays.
import { useTranslation } from '@mensa/i18n';
import type { MouseEvent } from 'react';
import { NavLink, Outlet } from 'react-router';
import { sessionStore } from '../api';
import { Button } from '../components/Button';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { useSession } from '../session/useSession';
import styles from './Shell.module.css';

const NAV = [
  { to: '/totals', label: 'dashboard.nav.totals' },
  { to: '/attention', label: 'dashboard.nav.attention' },
  { to: '/payments', label: 'dashboard.nav.payments' },
] as const;

// A CSS Module's class map is typed Record<string, string>, so with noUncheckedIndexedAccess a
// class reads as `string | undefined`. Plain elements accept that; NavLink's className does
// not (it also takes a function), so the class is settled to a string once here.
const navLinkClass = styles.navLink ?? '';

/**
 * The skip link's click. Without it the browser would only scroll to #main; focusing it moves
 * the keyboard there too, so the next Tab is the first link inside the page, not the header.
 */
function skipToMain(event: MouseEvent<HTMLAnchorElement>): void {
  const main = document.getElementById('main');
  if (main === null) return;
  event.preventDefault();
  main.focus();
}

export function Shell() {
  const { t } = useTranslation();
  const session = useSession();
  const name = session.status === 'signedIn' ? session.session.user.displayName : '';

  return (
    <div className={styles.shell}>
      {/* The first Tab stop on every page: keyboard and screen-reader users jump over the
          header straight to the page. Hidden until it has focus (Shell.module.css). */}
      <a className={styles.skipLink} href="#main" onClick={skipToMain}>
        {t('dashboard.skipToContent')}
      </a>
      <header className={styles.header}>
        <p className={styles.brand}>{t('dashboard.name')}</p>
        <nav aria-label={t('dashboard.nav.label')}>
          <ul className={styles.navList}>
            {NAV.map((item) => (
              <li key={item.to}>
                {/* NavLink sets aria-current="page" on the link of the page that is open, so a
                    screen reader says "current page"; the CSS styles the same attribute. */}
                <NavLink to={item.to} className={navLinkClass}>
                  {t(item.label)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.tools}>
          <LanguageSwitch />
          <p className={styles.user}>{t('dashboard.signedInAs', { name })}</p>
          <Button variant="outlined" icon="logout" onClick={() => void sessionStore.signOut()}>
            {t('session.signOut')}
          </Button>
        </div>
      </header>
      {/* tabIndex -1: focusable by the skip link (and by code), but not a Tab stop itself. */}
      <main id="main" tabIndex={-1} className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}
