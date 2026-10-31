import type { MenuItem } from '@mensa/api';
import { describe, expect, it } from 'vitest';
import {
  basketReducer,
  canAdd,
  canIncrement,
  EMPTY_BASKET,
  MAX_LINES,
  MAX_QUANTITY,
  pricedLines,
  toCreateOrder,
  totals,
  type Basket,
  type BasketAction,
} from './basket';

// Two items of the live campus menu (GET /mensas, 31 Oct), prices in cents.
const coffee: MenuItem = {
  id: 'item_campus_coffee',
  name: { de: 'Kaffee', en: 'Coffee' },
  prices: { student: 110, staff: 140, guest: 170 },
};
const veggie: MenuItem = {
  id: 'item_campus_veggie',
  name: { de: 'Tagesgericht vegetarisch', en: 'Vegetarian dish of the day' },
  prices: { student: 250, staff: 420, guest: 560 },
};
const menu = [coffee, veggie];

/** Runs the actions one after another from an empty basket. */
const run = (...actions: BasketAction[]): Basket => actions.reduce(basketReducer, EMPTY_BASKET);
const add = (itemId: string): BasketAction => ({ type: 'add', itemId });

/** A basket with `count` different items, one of each. */
const fullOfLines = (count: number): Basket =>
  Array.from({ length: count }, (_, i) => ({ itemId: `item_${i}`, quantity: 1 }));

describe('basketReducer', () => {
  it('add puts a new item at the end with quantity 1', () => {
    expect(run(add(coffee.id), add(veggie.id))).toEqual([
      { itemId: coffee.id, quantity: 1 },
      { itemId: veggie.id, quantity: 1 },
    ]);
  });

  it('add on an item already in the basket raises its line, it does not add a second line', () => {
    expect(run(add(coffee.id), add(veggie.id), add(coffee.id))).toEqual([
      { itemId: coffee.id, quantity: 2 },
      { itemId: veggie.id, quantity: 1 },
    ]);
  });

  it('increment raises an existing line', () => {
    expect(run(add(coffee.id), { type: 'increment', itemId: coffee.id })).toEqual([
      { itemId: coffee.id, quantity: 2 },
    ]);
  });

  it('increment does nothing for an item that is not in the basket', () => {
    const basket = run(add(coffee.id));
    expect(basketReducer(basket, { type: 'increment', itemId: veggie.id })).toBe(basket);
  });

  it('decrement lowers a line', () => {
    expect(run(add(coffee.id), add(coffee.id), { type: 'decrement', itemId: coffee.id })).toEqual([
      { itemId: coffee.id, quantity: 1 },
    ]);
  });

  it('decrement on a line of 1 removes the line', () => {
    expect(run(add(coffee.id), add(veggie.id), { type: 'decrement', itemId: coffee.id })).toEqual([
      { itemId: veggie.id, quantity: 1 },
    ]);
  });

  it('decrement does nothing for an item that is not in the basket', () => {
    const basket = run(add(coffee.id));
    expect(basketReducer(basket, { type: 'decrement', itemId: veggie.id })).toBe(basket);
  });

  it('remove drops the whole line, whatever its quantity', () => {
    expect(
      run(add(coffee.id), add(coffee.id), add(veggie.id), { type: 'remove', itemId: coffee.id }),
    ).toEqual([{ itemId: veggie.id, quantity: 1 }]);
  });

  it('remove does nothing for an item that is not in the basket', () => {
    const basket = run(add(coffee.id));
    expect(basketReducer(basket, { type: 'remove', itemId: veggie.id })).toBe(basket);
  });

  it('clear empties the basket', () => {
    expect(run(add(coffee.id), add(veggie.id), { type: 'clear' })).toEqual([]);
  });

  it('clear on an empty basket returns the same basket (no re-render)', () => {
    expect(basketReducer(EMPTY_BASKET, { type: 'clear' })).toBe(EMPTY_BASKET);
  });

  it('never changes the basket it was given', () => {
    const basket = run(add(coffee.id));
    const copy = structuredClone(basket);
    basketReducer(basket, add(coffee.id));
    basketReducer(basket, { type: 'decrement', itemId: coffee.id });
    expect(basket).toEqual(copy);
  });
});

describe('caps', () => {
  it('stops one line at MAX_QUANTITY (20, the spec maximum)', () => {
    expect(MAX_QUANTITY).toBe(20);
    const full = run(...Array.from({ length: MAX_QUANTITY }, () => add(coffee.id)));
    expect(full).toEqual([{ itemId: coffee.id, quantity: MAX_QUANTITY }]);
    expect(basketReducer(full, add(coffee.id))).toBe(full);
    expect(basketReducer(full, { type: 'increment', itemId: coffee.id })).toBe(full);
  });

  it('refuses a new line once the basket has MAX_LINES lines (20, the spec maxItems)', () => {
    expect(MAX_LINES).toBe(20);
    const full = fullOfLines(MAX_LINES);
    expect(basketReducer(full, add('item_new'))).toBe(full);
  });

  it('still raises an existing line when the basket has MAX_LINES lines', () => {
    const full = fullOfLines(MAX_LINES);
    expect(basketReducer(full, add('item_0'))[0]).toEqual({ itemId: 'item_0', quantity: 2 });
  });

  it('canAdd says whether a menu tap would change the basket', () => {
    const full = fullOfLines(MAX_LINES);
    expect(canAdd(EMPTY_BASKET, coffee.id)).toBe(true);
    expect(canAdd(full, 'item_0')).toBe(true);
    expect(canAdd(full, 'item_new')).toBe(false);
    const maxed = run(...Array.from({ length: MAX_QUANTITY }, () => add(coffee.id)));
    expect(canAdd(maxed, coffee.id)).toBe(false);
  });

  it('canIncrement is false at MAX_QUANTITY and for an item not in the basket', () => {
    const maxed = run(...Array.from({ length: MAX_QUANTITY }, () => add(coffee.id)));
    expect(canIncrement(run(add(coffee.id)), coffee.id)).toBe(true);
    expect(canIncrement(maxed, coffee.id)).toBe(false);
    expect(canIncrement(EMPTY_BASKET, coffee.id)).toBe(false);
  });
});

describe('pricedLines', () => {
  it('joins each line with its menu item, in basket order', () => {
    const lines = pricedLines(run(add(veggie.id), add(coffee.id)), menu);
    expect(lines.map((line) => line.item.id)).toEqual([veggie.id, coffee.id]);
  });

  it('leaves out a line whose item is no longer on the menu', () => {
    expect(pricedLines(run(add('item_gone'), add(coffee.id)), menu)).toEqual([
      { item: coffee, quantity: 1 },
    ]);
  });
});

describe('totals', () => {
  it('is zero for every group when the basket is empty', () => {
    expect(totals([])).toEqual({ student: 0, staff: 0, guest: 0 });
  });

  it('sums price × quantity per group, in cents', () => {
    // 2 × Kaffee + 1 × vegetarian: student 2×110 + 250 = 470, staff 2×140 + 420 = 700,
    // guest 2×170 + 560 = 900.
    const lines = pricedLines(run(add(coffee.id), add(coffee.id), add(veggie.id)), menu);
    expect(totals(lines)).toEqual({ student: 470, staff: 700, guest: 900 });
  });

  it('throws on a price that is not whole cents, rather than show a wrong total', () => {
    const broken: MenuItem = { ...coffee, prices: { student: 1.1, staff: 140, guest: 170 } };
    expect(() => totals([{ item: broken, quantity: 1 }])).toThrow(/whole number of cents/);
  });
});

describe('toCreateOrder', () => {
  it('is the POST /orders body: item ids and quantities, in basket order', () => {
    const lines = pricedLines(run(add(coffee.id), add(coffee.id), add(veggie.id)), menu);
    expect(toCreateOrder(lines)).toEqual({
      items: [
        { itemId: coffee.id, quantity: 2 },
        { itemId: veggie.id, quantity: 1 },
      ],
    });
  });
});
