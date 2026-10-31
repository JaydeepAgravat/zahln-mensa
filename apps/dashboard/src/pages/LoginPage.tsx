// /login: the finance sign-in form.
//
// Empty fields on purpose, with the test account written underneath instead of prefilled:
// a prefilled password teaches nobody anything and would ship as the default of a finance
// tool. The hint is there because this build talks to ZAHLN's test server, where finance /
// test1234 is the published test account the reviewers use; a production build would drop it.
import { useTranslation } from '@mensa/i18n';
import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { sessionStore } from '../api';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { Field } from '../components/Field';
import {
  hasDashboardAccess,
  signInToDashboard,
  type DashboardSignInError,
} from '../session/access';
import { returnPath } from '../session/returnPath';
import { useSession } from '../session/useSession';
import styles from './LoginPage.module.css';

interface Missing {
  username: boolean;
  password: boolean;
}

export function LoginPage() {
  const { t } = useTranslation();
  const session = useSession();
  const location = useLocation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<Missing>({ username: false, password: false });
  const [error, setError] = useState<DashboardSignInError | null>(null);

  // Signed in as finance (just now, or already): go to the page the guard sent us from. A
  // cashier's session fails this check, and signInToDashboard signs it out right after.
  if (session.status === 'signedIn' && hasDashboardAccess(session.session)) {
    return <Navigate to={returnPath(location.state)} replace />;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    // The browser would otherwise send the form as a page load (and put nothing on screen).
    event.preventDefault();
    if (busy) return;
    const empty = { username: username.trim() === '', password: password === '' };
    setMissing(empty);
    setError(null);
    if (empty.username || empty.password) return;
    setBusy(true);
    const result = await signInToDashboard(sessionStore, username.trim(), password);
    // On success this component is replaced by <Navigate> above; nothing left to do.
    if (result.ok) return;
    setBusy(false);
    setError(result.error);
  }

  return (
    <div className={styles.page}>
      <div className={styles.topBar}>
        <p className={styles.brand}>{t('dashboard.name')}</p>
        <LanguageSwitch />
      </div>
      <main className={styles.main}>
        <form
          className={styles.card}
          // The fields say what is missing themselves; the browser's own bubbles would be in
          // the browser's language, not the one chosen here.
          noValidate
          aria-labelledby="login-title"
          onSubmit={(event) => void onSubmit(event)}
        >
          <h1 id="login-title">{t('dashboard.login.title')}</h1>
          <p className={styles.subtitle}>{t('dashboard.login.subtitle')}</p>
          <Field
            label={t('dashboard.login.username')}
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            error={missing.username ? t('dashboard.login.required.username') : undefined}
          />
          <Field
            label={t('dashboard.login.password')}
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={missing.password ? t('dashboard.login.required.password') : undefined}
          />
          {/* role="alert": a screen reader reads the sentence as soon as it appears, without
              moving focus away from the form. Always in the DOM, so the announcement fires. */}
          <div role="alert" className={styles.alertSlot}>
            {error && (
              <p className={styles.error}>
                <Icon name="error" size={20} />
                {errorText(error, t)}
              </p>
            )}
          </div>
          <Button type="submit" size="large" busy={busy} className={styles.submit}>
            {busy ? t('dashboard.login.signingIn') : t('dashboard.login.submit')}
          </Button>
          <p className={styles.hint}>{t('dashboard.login.testAccount')}</p>
        </form>
      </main>
    </div>
  );
}

/** The sentence for each way a sign-in can fail. */
function errorText(error: DashboardSignInError, t: ReturnType<typeof useTranslation>['t']): string {
  switch (error.kind) {
    case 'wrongCredentials':
      return t('dashboard.login.error.wrongCredentials');
    case 'offline':
      return t('dashboard.login.error.offline');
    case 'problem':
      return t('dashboard.login.error.problem', { code: error.code });
    case 'notFinance':
      return t('dashboard.login.error.notFinance');
  }
}
