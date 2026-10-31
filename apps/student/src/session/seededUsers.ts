// The accounts this app signs in with: ZAHLN's seeded payer users and their password.
// Each app knows its own seeded users (the till has the cashiers); the shared session store in
// @mensa/api knows none of them and takes the password as an argument.

/**
 * The password of ZAHLN's seeded test users (student, staff, guest, cashier, finance).
 * In one place on purpose: this is ZAHLN's test environment, where every seeded user has this
 * password. A production app would ask the user for the password once, or better keep a
 * device-bound refresh token in SecureStore, and never embed a password in the app.
 * ADR-004 records this decision.
 */
export const TEST_PASSWORD = 'test1234';

/** The seeded payer accounts the start screen offers. */
export const SEEDED_USERS = ['student', 'staff', 'guest'] as const;
export type SeededUser = (typeof SEEDED_USERS)[number];
