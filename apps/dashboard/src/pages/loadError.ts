// The sentence under a failed read on the payment pages: the same three kinds as the totals
// page (no access, offline, a server problem with its code), from totals/totals.ts.
import type { useTranslation } from '@mensa/i18n';
import { totalsError } from '../totals/totals';

type Translate = ReturnType<typeof useTranslation>['t'];

export function loadErrorSentence(error: unknown, t: Translate): string {
  const kind = totalsError(error);
  switch (kind.kind) {
    case 'noAccess':
      return t('dashboard.totals.error.noAccess');
    case 'offline':
      return t('dashboard.totals.error.offline');
    case 'problem':
      return t('dashboard.totals.error.problem', { code: kind.code });
  }
}
