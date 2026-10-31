import type { Mensa, MensaList, User } from '@mensa/api';
import { describe, expect, it } from 'vitest';
import { itemName, myMensa, tillName } from './mensa';

const campus: Mensa = {
  id: 'mensa_campus',
  name: 'Mensa am Campus',
  city: 'Musterstadt',
  tills: [
    { id: 'till_campus_1', name: 'Kasse 1' },
    { id: 'till_campus_2', name: 'Kasse 2' },
  ],
  menu: [
    {
      id: 'item_campus_coffee',
      name: { de: 'Kaffee', en: 'Coffee' },
      prices: { student: 110, staff: 140, guest: 170 },
    },
  ],
};
const nord: Mensa = { ...campus, id: 'mensa_nord', name: 'Mensa Nord', tills: [], menu: [] };
const list: MensaList = { items: [nord, campus] };

// The cashier user exactly as POST /sessions returned it for cashier-campus-1 (31 Oct).
const cashier: User = {
  id: 'usr_cashier_campus_1',
  displayName: 'Mensa am Campus, Kasse 1',
  role: 'cashier',
  priceGroup: null,
  tillId: 'till_campus_1',
  mensaId: 'mensa_campus',
};

describe('myMensa', () => {
  it("finds the cashier's own mensa by mensaId", () => {
    expect(myMensa(list, cashier)).toBe(campus);
  });

  it('is null when the user has no mensa (a payer account)', () => {
    const student: User = { id: 'usr_s', displayName: 'S', role: 'student', priceGroup: 'student' };
    expect(myMensa(list, student)).toBeNull();
    expect(myMensa(list, { ...cashier, mensaId: null })).toBeNull();
  });

  it('is null when the mensa is not in the list', () => {
    expect(myMensa({ items: [nord] }, cashier)).toBeNull();
  });
});

describe('tillName', () => {
  it("is the server's name of the cashier's till", () => {
    expect(tillName(campus, 'till_campus_2')).toBe('Kasse 2');
  });

  it('is null for a missing or unknown till id', () => {
    expect(tillName(campus, null)).toBeNull();
    expect(tillName(campus, undefined)).toBeNull();
    expect(tillName(campus, 'till_nord_1')).toBeNull();
  });
});

describe('itemName', () => {
  it('picks the name in the app language', () => {
    const [coffee] = campus.menu;
    if (coffee === undefined) throw new Error('fixture has no item');
    expect(itemName(coffee, 'de')).toBe('Kaffee');
    expect(itemName(coffee, 'en')).toBe('Coffee');
  });
});
