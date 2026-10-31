// The basket the cashier is ringing up: which menu items, how many of each. Pure (no React
// Native), so Vitest checks every action and every cap.
//
// A reducer, not one useState per line: "add Kaffee" must either raise the Kaffee line or
// append a new one, and must respect the caps; "−" on a line of 1 must remove the line. With a
// reducer every one of those rules lives in one function the screen cannot get around, the
// screen only says WHAT happened (dispatch({ type: 'add', itemId })), and each rule is a
// three-line test.
//
// The basket holds item ids and quantities only. Names and prices come from the menu (GET
// /mensas) when the screen draws or totals it, so a language switch or a menu refresh never
// leaves a stale name or price inside the basket. The server prices the order itself on
// POST /orders (S3); our totals are what the cashier sees before that.
import { addCents, cents, type Cents } from '@mensa/domain';
import type { CreateOrder, MenuItem } from '@mensa/api';

/**
 * At most this many lines (different items) in one order: the spec's `maxItems: 20` on
 * POST /orders. A bigger basket would only be refused when the cashier rings it up.
 */
export const MAX_LINES = 20;

/**
 * At most this many of one item: the spec's `maximum: 20` on an order line's quantity. Twenty
 * of one dish is already a group order; the cap mainly stops a stuck finger or a double tap
 * spree from building a basket the server would refuse.
 */
export const MAX_QUANTITY = 20;

export interface BasketLine {
  itemId: string;
  quantity: number;
}

/** The lines in the order they were first added (the cashier reads them top to bottom). */
export type Basket = readonly BasketLine[];

export const EMPTY_BASKET: Basket = [];

export type BasketAction =
  /** A tap on a menu row: one more of that item, as a new line if it is not in the basket. */
  | { type: 'add'; itemId: string }
  /** "+" on a basket line: one more of an item already in the basket. */
  | { type: 'increment'; itemId: string }
  /** "−" on a basket line: one fewer; at 1 the line goes away. */
  | { type: 'decrement'; itemId: string }
  /** Drops the whole line, whatever its quantity. */
  | { type: 'remove'; itemId: string }
  /** "Clear": an empty basket (also after an order is rung up, from S3). */
  | { type: 'clear' };

/**
 * The next basket after `action`. Returns the SAME array when nothing changes (a cap was hit,
 * the item is not in the basket), so React sees no change and skips the re-render.
 */
export function basketReducer(basket: Basket, action: BasketAction): Basket {
  switch (action.type) {
    case 'add':
      if (!basket.some((line) => line.itemId === action.itemId)) {
        if (basket.length >= MAX_LINES) return basket;
        return [...basket, { itemId: action.itemId, quantity: 1 }];
      }
      return changeQuantity(basket, action.itemId, +1);
    case 'increment':
      return changeQuantity(basket, action.itemId, +1);
    case 'decrement':
      return changeQuantity(basket, action.itemId, -1);
    case 'remove':
      return basket.some((line) => line.itemId === action.itemId)
        ? basket.filter((line) => line.itemId !== action.itemId)
        : basket;
    case 'clear':
      return basket.length === 0 ? basket : EMPTY_BASKET;
  }
}

/** Adds `delta` to one line, keeping 1..MAX_QUANTITY; a line that would reach 0 is removed. */
function changeQuantity(basket: Basket, itemId: string, delta: 1 | -1): Basket {
  const line = basket.find((candidate) => candidate.itemId === itemId);
  if (line === undefined) return basket;
  const quantity = line.quantity + delta;
  if (quantity > MAX_QUANTITY) return basket;
  if (quantity <= 0) return basket.filter((candidate) => candidate.itemId !== itemId);
  return basket.map((candidate) => (candidate === line ? { itemId, quantity } : candidate));
}

/**
 * True when a tap on this menu item would change the basket: false once its line holds
 * MAX_QUANTITY, or when it is new and the basket already has MAX_LINES lines. The screen
 * greys the row out then, instead of letting a tap do nothing.
 */
export function canAdd(basket: Basket, itemId: string): boolean {
  return basketReducer(basket, { type: 'add', itemId }) !== basket;
}

/** True when "+" on this basket line would change it (false at MAX_QUANTITY). */
export function canIncrement(basket: Basket, itemId: string): boolean {
  return basketReducer(basket, { type: 'increment', itemId }) !== basket;
}

/** A basket line joined with its menu item, for drawing and totalling. */
export interface PricedLine {
  item: MenuItem;
  quantity: number;
}

/**
 * The basket's lines with their menu items, in basket order. A line whose item is no longer
 * on the menu (the menu was refreshed and the item dropped) is left out, so it is neither
 * shown nor counted nor sent.
 */
export function pricedLines(basket: Basket, menu: readonly MenuItem[]): PricedLine[] {
  const byId = new Map(menu.map((item) => [item.id, item]));
  return basket.flatMap((line) => {
    const item = byId.get(line.itemId);
    return item === undefined ? [] : [{ item, quantity: line.quantity }];
  });
}

/** One total per price group: the till does not know who will pay, so it shows all three. */
export interface Totals {
  student: Cents;
  staff: Cents;
  guest: Cents;
}

/**
 * Sum of unit price × quantity per price group, in whole cents (integer maths, never euros as
 * decimals). cents() checks every price the server sent; a broken one throws instead of
 * showing a wrong total.
 */
export function totals(lines: readonly PricedLine[]): Totals {
  const zero = cents(0);
  return lines.reduce<Totals>(
    (sum, { item, quantity }) => ({
      student: addCents(sum.student, cents(item.prices.student * quantity)),
      staff: addCents(sum.staff, cents(item.prices.staff * quantity)),
      guest: addCents(sum.guest, cents(item.prices.guest * quantity)),
    }),
    { student: zero, staff: zero, guest: zero },
  );
}

/** The body of POST /orders for these lines (S3 sends it). */
export function toCreateOrder(lines: readonly PricedLine[]): CreateOrder {
  return { items: lines.map(({ item, quantity }) => ({ itemId: item.id, quantity })) };
}
