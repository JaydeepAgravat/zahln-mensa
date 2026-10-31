// The accounts this till signs in with: ZAHLN's six seeded cashiers and their password.
// The shared session store in @mensa/api knows no users; each app keeps its own list.
//
// The mensa names are written here, not read from GET /mensas: that call needs a token, and
// this list is what the cashier picks from BEFORE anyone is signed in. They are the server's
// own names (proper names, the same in German and English), checked against GET /mensas on
// 31 Oct; after sign-in the menu screen shows the server's names.

/**
 * The password of ZAHLN's seeded test users. Every seeded user of the test environment has
 * it, so there is nothing to protect; a production till would have each cashier type their
 * own password (or badge in) and never embed one. ADR-004 records this for both apps.
 */
export const TEST_PASSWORD = 'test1234';

export interface SeededCashier {
  username: string;
  mensaId: string;
  mensaName: string;
  /** The till's number within its mensa: cashier-campus-2 works at "Kasse 2". */
  tillNumber: number;
}

/** In the order the login screen shows the mensas: the big one first. */
export const SEEDED_CASHIERS: readonly SeededCashier[] = [
  {
    username: 'cashier-campus-1',
    mensaId: 'mensa_campus',
    mensaName: 'Mensa am Campus',
    tillNumber: 1,
  },
  {
    username: 'cashier-campus-2',
    mensaId: 'mensa_campus',
    mensaName: 'Mensa am Campus',
    tillNumber: 2,
  },
  {
    username: 'cashier-campus-3',
    mensaId: 'mensa_campus',
    mensaName: 'Mensa am Campus',
    tillNumber: 3,
  },
  { username: 'cashier-nord-1', mensaId: 'mensa_nord', mensaName: 'Mensa Nord', tillNumber: 1 },
  { username: 'cashier-nord-2', mensaId: 'mensa_nord', mensaName: 'Mensa Nord', tillNumber: 2 },
  {
    username: 'cashier-bibliothek-1',
    mensaId: 'cafe_bibliothek',
    mensaName: 'Cafeteria Bibliothek',
    tillNumber: 1,
  },
];

/** One column of the login screen: a mensa and its cashiers. */
export interface CashierGroup {
  mensaId: string;
  mensaName: string;
  cashiers: SeededCashier[];
}

/**
 * The cashiers grouped by mensa, mensas in the order they first appear, cashiers by till
 * number. Pure, so the screen only draws the result.
 */
export function cashiersByMensa(
  cashiers: readonly SeededCashier[] = SEEDED_CASHIERS,
): CashierGroup[] {
  const groups = new Map<string, CashierGroup>();
  for (const cashier of cashiers) {
    let group = groups.get(cashier.mensaId);
    if (group === undefined) {
      group = { mensaId: cashier.mensaId, mensaName: cashier.mensaName, cashiers: [] };
      groups.set(cashier.mensaId, group);
    }
    group.cashiers.push(cashier);
  }
  // A Map keeps insertion order, so the mensas stay in first-seen order.
  return [...groups.values()].map((group) => ({
    ...group,
    cashiers: [...group.cashiers].sort((a, b) => a.tillNumber - b.tillNumber),
  }));
}
