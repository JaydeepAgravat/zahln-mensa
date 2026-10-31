// /payments?q=&status=&mensaId=&tillId=&from=&to=: the payment search.
//
// - The URL holds the SUBMITTED search (payments/filters.ts); the form is a draft. A request
//   goes out only on "Search" (or Enter), never per keystroke: each request is a page of 50
//   payments, and typing "usr_student" would otherwise send eleven of them, most for prefixes
//   nobody wanted.
// - "Search" with an empty form searches every payment. An empty URL cannot say that (it is
//   also what "Clear" leaves), so that one choice rides in the history entry's state
//   ({ searchAll: true }): Back, Forward and a reload keep it, a typed or shared link does not.
// - Pages: useInfiniteQuery, 50 a page, "Load more" follows `nextCursor`; every read goes
//   through the per-row version guard (payments/pages.ts).
// - No polling: a search is a snapshot the user asked for. "Search" again with the same
//   filters starts it over from page 1 with fresh data.
// - "Export CSV" (S10) saves the SUBMITTED search, every page of it, not the form's draft and
//   not only the rows loaded on screen (export/useCsvExport.ts). A new search or leaving the
//   page aborts a running export.
import { mensasQuery, paymentsQuery, queryKeys, type Mensa, type PaymentPage } from '@mensa/api';
import { pickLanguage, useTranslation } from '@mensa/i18n';
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { api, serverClock } from '../api';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { StateMessage } from '../components/StateMessage';
import { exportFilename } from '../export/csv';
import { ExportStatus } from '../export/ExportStatus';
import { useCsvExport } from '../export/useCsvExport';
import {
  EMPTY_FILTERS,
  filtersFromParams,
  hasFilters,
  paramsFromFilters,
  toPaymentFilters,
  validateFilters,
  type FiltersError,
  type SearchFilters,
} from '../payments/filters';
import { flattenPages, mergePaymentPages } from '../payments/pages';
import { PaymentsTable } from '../payments/PaymentsTable';
import { keepNewest } from '../query/keepNewest';
import { loadErrorSentence } from './loadError';
import styles from './Page.module.css';
import local from './PaymentsPage.module.css';

/** The history state that marks "Search pressed with an empty form": every payment. */
interface SearchState {
  searchAll: true;
}

function isSearchAll(state: unknown): boolean {
  return typeof state === 'object' && state !== null && 'searchAll' in state;
}

export function PaymentsPage() {
  const { t, i18n } = useTranslation();
  const language = pickLanguage([i18n.resolvedLanguage ?? i18n.language]);
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const queryClient = useQueryClient();

  // The submitted search, from the URL (checked: bad values are ignored).
  const submitted = filtersFromParams(params);
  const urlKey = params.toString();
  const searchAll = isSearchAll(location.state);
  const urlError = validateFilters(submitted);
  const active = (hasFilters(submitted) || searchAll) && urlError === null;
  const apiFilters = toPaymentFilters(submitted);

  // The export follows the submitted search; "search all" is part of it (same empty URL).
  const csv = useCsvExport(searchAll ? `${urlKey}#all` : urlKey);
  const exporting = csv.state.kind === 'running';
  function startExport(): void {
    csv.start(apiFilters, exportFilename(submitted, serverClock.now()));
  }

  // The form's draft follows the URL when it changes from outside (Back, Forward, a link).
  // State adjusted during render, React's pattern for following a value, no effect.
  const [draft, setDraft] = useState<SearchFilters>(submitted);
  const [draftError, setDraftError] = useState<FiltersError | null>(null);
  const [shownKey, setShownKey] = useState(urlKey);
  if (shownKey !== urlKey) {
    setShownKey(urlKey);
    setDraft(submitted);
    setDraftError(null);
  }
  const rangeError = draftError ?? urlError;

  // The mensas and their tills for the selects. They hardly ever change: read once a session.
  const mensas = useQuery({ ...mensasQuery(api), staleTime: Infinity });
  const mensaList: readonly Mensa[] = mensas.data?.items ?? [];
  const tills = mensaList.find((mensa) => mensa.id === draft.mensaId)?.tills ?? [];

  // All pages of one search under one key (the cursor is the page param, not part of the key).
  // 'pages' keeps it apart from a plain useQuery of the same filters, whose data is one page.
  const queryKey = [...queryKeys.payments(apiFilters), 'pages'] as const;
  const results = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) =>
      // The shared query options do the request (time limit, retries, problem+json); only
      // their fetch is used here, under this key.
      paymentsQuery(
        api,
        pageParam === undefined ? apiFilters : { ...apiFilters, cursor: pageParam },
      ).queryFn({ signal }),
    initialPageParam: undefined as string | undefined,
    // null on the last page → undefined, which TanStack reads as "no next page".
    getNextPageParam: (lastPage: PaymentPage) => lastPage.nextCursor ?? undefined,
    enabled: active,
    retry: false,
    // A snapshot: no polling, no refetch on focus. A new "Search" starts it over (onSubmit).
    staleTime: Infinity,
    // While a new search loads, the last results stay on screen (dimmed, "Searching …")
    // instead of a blank page that jumps. TanStack 5 supports this for infinite queries.
    placeholderData: keepPreviousData,
    // The per-row version guard across all loaded pages (keepNewest, pages.ts).
    structuralSharing: keepNewest(mergePaymentPages),
  });
  const rows = results.data === undefined ? [] : flattenPages(results.data.pages);

  // "Load more" disappears once the last page is in. The button had the keyboard focus, and
  // a removed element hands it to <body>: the next Tab would start at the top of the page. So
  // the focus moves to the count line ("64 payments shown. All matching payments are shown."),
  // which a screen reader then reads.
  const countLine = useRef<HTMLParagraphElement>(null);
  async function loadMore(): Promise<void> {
    const next = await results.fetchNextPage();
    if (!next.hasNextPage) countLine.current?.focus();
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const error = validateFilters(draft);
    setDraftError(error);
    if (error !== null) return;
    const next = paramsFromFilters(draft);
    const all = !hasFilters(draft);
    if (next.toString() === urlKey && (all ? searchAll : true)) {
      // The same search again: start over from page 1 with fresh data. resetQueries drops the
      // loaded pages and refetches only the first (a refetch would read every loaded page).
      void queryClient.resetQueries({ queryKey, exact: true });
      return;
    }
    setParams(next, all ? { state: { searchAll: true } satisfies SearchState } : undefined);
  }

  function onClear(): void {
    setDraft(EMPTY_FILTERS);
    setDraftError(null);
    // No request until the next "Search". `replace` when the URL is already empty, so Clear
    // twice does not leave two identical history entries.
    setParams(new URLSearchParams(), { replace: urlKey === '' && !searchAll });
  }

  const set = (patch: Partial<SearchFilters>) => {
    setDraft((current) => ({ ...current, ...patch }));
    if ('from' in patch || 'to' in patch) setDraftError(null);
  };

  const ids = {
    q: useId(),
    qHint: useId(),
    status: useId(),
    mensa: useId(),
    till: useId(),
    tillHint: useId(),
    from: useId(),
    to: useId(),
    datesHint: useId(),
    error: useId(),
    exportHint: useId(),
  };
  const dateDescribedBy = rangeError === null ? ids.datesHint : `${ids.datesHint} ${ids.error}`;
  const loadingFirst = results.isPending && results.fetchStatus === 'fetching';
  const busy = results.isPlaceholderData || loadingFirst;

  return (
    <div className={styles.page}>
      <h1>{t('dashboard.payments.title')}</h1>
      <p className={styles.intro}>{t('dashboard.payments.intro')}</p>

      <form
        role="search"
        aria-label={t('dashboard.payments.form')}
        className={local.form}
        // Our own error sentence, in the chosen language, instead of the browser's bubbles.
        noValidate
        onSubmit={onSubmit}
      >
        <div className={`${local.field} ${local.wide}`}>
          <label htmlFor={ids.q} className={local.label}>
            {t('dashboard.payments.q')}
          </label>
          <input
            id={ids.q}
            type="search"
            className={local.input}
            value={draft.q}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={ids.qHint}
            onChange={(event) => set({ q: event.target.value })}
          />
          <p id={ids.qHint} className={local.hint}>
            {t('dashboard.payments.qHint')}
          </p>
        </div>

        <div className={local.field}>
          <label htmlFor={ids.status} className={local.label}>
            {t('dashboard.payments.status')}
          </label>
          <select
            id={ids.status}
            className={local.input}
            value={draft.status}
            onChange={(event) => set({ status: event.target.value as SearchFilters['status'] })}
          >
            <option value="">{t('dashboard.payments.statusAll')}</option>
            <option value="pending">{t('status.payment.pending')}</option>
            <option value="confirmed">{t('status.payment.confirmed')}</option>
            <option value="declined">{t('status.payment.declined')}</option>
          </select>
        </div>

        <div className={local.field}>
          <label htmlFor={ids.mensa} className={local.label}>
            {t('dashboard.payments.mensa')}
          </label>
          <select
            id={ids.mensa}
            className={local.input}
            value={draft.mensaId}
            // A till belongs to one mensa: a new mensa empties the till choice.
            onChange={(event) => set({ mensaId: event.target.value, tillId: '' })}
          >
            <option value="">{t('dashboard.payments.mensaAll')}</option>
            {mensaList.map((mensa) => (
              <option key={mensa.id} value={mensa.id}>
                {mensa.name}
              </option>
            ))}
          </select>
        </div>

        <div className={local.field}>
          <label htmlFor={ids.till} className={local.label}>
            {t('dashboard.payments.till')}
          </label>
          <select
            id={ids.till}
            className={local.input}
            value={draft.tillId}
            disabled={draft.mensaId === ''}
            aria-describedby={draft.mensaId === '' ? ids.tillHint : undefined}
            onChange={(event) => set({ tillId: event.target.value })}
          >
            <option value="">{t('dashboard.payments.tillAll')}</option>
            {tills.map((till) => (
              <option key={till.id} value={till.id}>
                {till.name}
              </option>
            ))}
          </select>
          {draft.mensaId === '' && (
            <p id={ids.tillHint} className={local.hint}>
              {t('dashboard.payments.tillHint')}
            </p>
          )}
        </div>

        <div className={local.field}>
          <label htmlFor={ids.from} className={local.label}>
            {t('dashboard.payments.from')}
          </label>
          <input
            id={ids.from}
            type="date"
            className={local.input}
            value={draft.from}
            aria-invalid={rangeError !== null || undefined}
            aria-describedby={dateDescribedBy}
            onChange={(event) => set({ from: event.target.value })}
          />
        </div>

        <div className={local.field}>
          <label htmlFor={ids.to} className={local.label}>
            {t('dashboard.payments.to')}
          </label>
          <input
            id={ids.to}
            type="date"
            className={local.input}
            value={draft.to}
            aria-invalid={rangeError !== null || undefined}
            aria-describedby={dateDescribedBy}
            onChange={(event) => set({ to: event.target.value })}
          />
        </div>

        <p id={ids.datesHint} className={`${local.hint} ${local.full}`}>
          {t('dashboard.payments.datesHint')}
        </p>

        {/* role="alert": read out as soon as the sentence appears. Always in the DOM. */}
        <div role="alert" className={local.full}>
          {rangeError !== null && (
            <p id={ids.error} className={local.error}>
              <Icon name="error" size={20} />
              {t('dashboard.payments.error.range')}
            </p>
          )}
        </div>

        <div className={`${local.actions} ${local.full}`}>
          <Button type="submit" icon="search">
            {t('dashboard.payments.submit')}
          </Button>
          <Button variant="outlined" onClick={onClear}>
            {t('dashboard.payments.clear')}
          </Button>
          {/* One button for both: while a walk runs it is "Cancel export", so the focus stays
              on it and the same key press stops what it started. Disabled until a search is
              submitted: there is nothing to export yet. */}
          <Button
            variant="outlined"
            icon={exporting ? 'cancel' : 'download'}
            disabled={!active}
            aria-describedby={ids.exportHint}
            onClick={exporting ? csv.cancel : startExport}
          >
            {exporting ? t('dashboard.export.cancel') : t('dashboard.export.button')}
          </Button>
        </div>
        <p id={ids.exportHint} className={`${local.hint} ${local.full}`}>
          {t('dashboard.export.hint')}
        </p>
      </form>

      <ExportStatus state={csv.state} onRetry={startExport} />

      <section aria-busy={busy} className={local.results}>
        {!active ? (
          urlError === null && <p className={local.muted}>{t('dashboard.payments.idle')}</p>
        ) : results.data === undefined ? (
          results.isError ? (
            <StateMessage
              icon="error"
              tone="error"
              message={`${t('dashboard.payments.error.load')} ${loadErrorSentence(results.error, t)}`}
              action={
                <Button variant="outlined" icon="refresh" onClick={() => void results.refetch()}>
                  {t('common.retry')}
                </Button>
              }
            />
          ) : (
            <p className={local.muted}>{t('dashboard.payments.searching')}</p>
          )
        ) : (
          <>
            {results.isPlaceholderData && (
              <p className={local.muted}>{t('dashboard.payments.searching')}</p>
            )}
            <div className={results.isPlaceholderData ? local.stale : undefined}>
              {rows.length === 0 ? (
                <StateMessage icon="help-outline" message={t('dashboard.payments.empty')} />
              ) : (
                <PaymentsTable
                  caption={t('dashboard.payments.caption')}
                  payments={rows}
                  language={language}
                />
              )}
            </div>
            {!results.isPlaceholderData && rows.length > 0 && (
              <div className={local.more}>
                <p ref={countLine} tabIndex={-1} className={local.muted}>
                  {t('dashboard.payments.shown', { count: rows.length })}
                  {!results.hasNextPage && ` ${t('dashboard.payments.allShown')}`}
                </p>
                {results.isFetchNextPageError && (
                  <StateMessage
                    icon="error"
                    tone="error"
                    message={`${t('dashboard.payments.error.more')} ${loadErrorSentence(results.error, t)}`}
                  />
                )}
                {results.hasNextPage && (
                  <Button
                    variant="outlined"
                    busy={results.isFetchingNextPage}
                    onClick={() => void loadMore()}
                  >
                    {results.isFetchingNextPage
                      ? t('dashboard.payments.loadingMore')
                      : t('dashboard.payments.loadMore')}
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
