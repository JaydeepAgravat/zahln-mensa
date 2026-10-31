// A test fixture: an order as POST /orders answers a cashier (the shape seen live on 29 Oct:
// Kaffee ×2 + Suppe at Mensa am Campus, Kasse 1). Only the tests import it.
import type { Order } from '@mensa/api';

export const sampleOrder: Order = {
  id: 'ord_a9b64eefc8baa1c5',
  status: 'open',
  mensa: { id: 'm_campus', name: 'Mensa am Campus' },
  till: { id: 't_campus_1', name: 'Kasse 1' },
  items: [
    {
      itemId: 'i_kaffee',
      name: { de: 'Kaffee', en: 'Coffee' },
      quantity: 2,
      unitPrices: { student: 110, staff: 140, guest: 170 },
    },
    {
      itemId: 'i_suppe',
      name: { de: 'Suppe', en: 'Soup' },
      quantity: 1,
      unitPrices: { student: 120, staff: 200, guest: 260 },
    },
  ],
  qrPayload: 'zahln://pay?order=ord_a9b64eefc8baa1c5',
  currency: 'EUR',
  amounts: { student: 340, staff: 480, guest: 600 },
  createdAt: '2026-10-31T10:00:00Z',
  expiresAt: '2026-10-31T10:05:00Z',
  version: 1,
};
