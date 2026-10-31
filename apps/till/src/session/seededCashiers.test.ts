import { describe, expect, it } from 'vitest';
import { cashiersByMensa, SEEDED_CASHIERS, type SeededCashier } from './seededCashiers';

describe('SEEDED_CASHIERS', () => {
  it("lists ZAHLN's six seeded cashiers", () => {
    expect(SEEDED_CASHIERS.map((cashier) => cashier.username)).toEqual([
      'cashier-campus-1',
      'cashier-campus-2',
      'cashier-campus-3',
      'cashier-nord-1',
      'cashier-nord-2',
      'cashier-bibliothek-1',
    ]);
  });
});

describe('cashiersByMensa', () => {
  it('makes one group per mensa, in the order the mensas first appear', () => {
    const groups = cashiersByMensa();
    expect(groups.map((group) => [group.mensaName, group.cashiers.length])).toEqual([
      ['Mensa am Campus', 3],
      ['Mensa Nord', 2],
      ['Cafeteria Bibliothek', 1],
    ]);
  });

  it('sorts the cashiers of a mensa by till number', () => {
    const cashier = (tillNumber: number): SeededCashier => ({
      username: `cashier-x-${tillNumber}`,
      mensaId: 'mensa_x',
      mensaName: 'X',
      tillNumber,
    });
    const [group] = cashiersByMensa([cashier(2), cashier(1), cashier(3)]);
    expect(group?.cashiers.map((c) => c.tillNumber)).toEqual([1, 2, 3]);
  });

  it('is empty for no cashiers', () => {
    expect(cashiersByMensa([])).toEqual([]);
  });
});
