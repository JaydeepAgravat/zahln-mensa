// Finds what the till needs in GET /mensas: the cashier's own mensa (its menu) and the name of
// the till they work at. Pure, so Vitest checks the lookups.
//
// GET /mensas answers with every mensa; the cashier's user (from POST /sessions) names theirs
// with `mensaId` and their till with `tillId`. The server only accepts items of the cashier's
// own mensa on POST /orders, so the till must never show another mensa's menu.
import type { Language } from '@mensa/i18n';
import type { Mensa, MensaList, MenuItem, User } from '@mensa/api';

/** The mensa the user works at, or null (not a cashier, or the mensa is not in the list). */
export function myMensa(list: MensaList, user: User): Mensa | null {
  if (user.mensaId === undefined || user.mensaId === null) return null;
  return list.items.find((mensa) => mensa.id === user.mensaId) ?? null;
}

/** The till's name as the server writes it ("Kasse 1"), or null if the mensa has no such till. */
export function tillName(mensa: Mensa, tillId: string | null | undefined): string | null {
  if (tillId === undefined || tillId === null) return null;
  return mensa.tills.find((till) => till.id === tillId)?.name ?? null;
}

/**
 * A dish's name in the app's language. The server sends both (`name: { de, en }`, a
 * LocalizedText), so a language switch changes every name at once, without a new request.
 */
export function itemName(item: MenuItem, language: Language): string {
  return item.name[language];
}
