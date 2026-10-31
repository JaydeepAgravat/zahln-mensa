// The dashboard's routes, in react-router's declarative mode: <BrowserRouter> reads the URL,
// <Routes> picks the first <Route> whose path matches, and nested routes render inside their
// parent's <Outlet />. No loaders or actions (react-router's data and framework modes): the
// pages read their data through TanStack Query, like the Expo apps, so caching, polling and
// retries work the same way everywhere.
//
//   /login              the sign-in form (anyone)
//   /                   → /totals
//   /totals             daily totals            ┐
//   /attention          needs attention         │ inside <RequireFinance> and the <Shell>
//   /payments           payment search          │
//   /payments/:id       one payment             ┘
//   anything else       → /totals (the guard sends signed-out visitors to /login first)
import { useTranslation } from '@mensa/i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, useLayoutEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { RequireFinance } from './layout/RequireFinance';
import { Shell } from './layout/Shell';
import { AttentionPage } from './pages/AttentionPage';
import { LoginPage } from './pages/LoginPage';
import { PaymentDetailPage } from './pages/PaymentDetailPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { TotalsPage } from './pages/TotalsPage';
import { queryClient } from './query/queryClient';
import { HOME_PATH } from './session/returnPath';

// TanStack Query's devtools panel (the web counterpart of the Rozenite panel in the Expo
// apps), in development only. import.meta.env.DEV is replaced by `false` in `vite build`, so
// the import() is dead code there and the devtools never reach the production bundle. lazy()
// loads them as a separate chunk after the app has drawn.
const QueryDevtools = import.meta.env.DEV
  ? lazy(() =>
      import('@tanstack/react-query-devtools').then((module) => ({
        default: module.ReactQueryDevtools,
      })),
    )
  : null;

export function App() {
  useDocumentLanguage();
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            element={
              <RequireFinance>
                <Shell />
              </RequireFinance>
            }
          >
            <Route index element={<Navigate to={HOME_PATH} replace />} />
            <Route path="totals" element={<TotalsPage />} />
            <Route path="attention" element={<AttentionPage />} />
            <Route path="payments" element={<PaymentsPage />} />
            <Route path="payments/:id" element={<PaymentDetailPage />} />
            <Route path="*" element={<Navigate to={HOME_PATH} replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
      {QueryDevtools && (
        <Suspense fallback={null}>
          <QueryDevtools initialIsOpen={false} />
        </Suspense>
      )}
    </QueryClientProvider>
  );
}

/**
 * Keeps <html lang> and the tab title in the chosen language. lang tells screen readers which
 * voice to use and the browser which hyphenation and spell-check rules apply; useTranslation
 * re-renders this component when the language changes, and the effect runs again.
 *
 * A layout effect on purpose: React runs all layout effects of a render before any normal
 * effect, so a page that names the tab itself in a normal effect (the payment detail: its id)
 * always writes last, also when a language switch re-runs both. With two normal effects the
 * parent's would run after the child's and overwrite the page's title with the app's.
 */
function useDocumentLanguage(): void {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? i18n.language;
  const title = t('dashboard.title');
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.title = title;
  }, [language, title]);
}
