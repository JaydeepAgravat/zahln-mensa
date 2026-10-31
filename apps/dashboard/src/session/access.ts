// Who may use the dashboard, and the sign-in that enforces it. Pure (no React, no browser), so
// Vitest checks it in Node with the real session store and a scripted server (access.test.ts).
//
// Any seeded account can log in to the API: students, cashiers and finance. Only finance may
// see the dashboard. This check is for the screen only: it decides what we show, and it signs a
// wrong account straight out again. The protection is on the server, whatever this code does:
// per the spec, GET /reports/daily-totals answers 403 to other roles, and GET /payments only
// returns what the caller's role may see (a cashier their own till's payments, a payer their own).
import {
  describeSignInFailure,
  type Session,
  type SessionStore,
  type SignInError,
} from '@mensa/api';

/** True when this session may use the finance dashboard. */
export function hasDashboardAccess(session: Session): boolean {
  return session.user.role === 'finance';
}

/** Why a dashboard sign-in failed: the shared three kinds, plus "valid login, wrong role". */
export type DashboardSignInError = SignInError | { kind: 'notFinance' };

export type DashboardSignInResult = { ok: true } | { ok: false; error: DashboardSignInError };

/**
 * Logs in, then keeps the session only if it is a finance account. Anyone else is signed out
 * at once (so no token of theirs stays in memory) and gets the "no access" sentence.
 */
export async function signInToDashboard(
  store: Pick<SessionStore, 'signIn' | 'signOut' | 'getState'>,
  username: string,
  password: string,
): Promise<DashboardSignInResult> {
  const result = await store.signIn(username, password);
  if (!result.ok) return { ok: false, error: describeSignInFailure(result.failure) };
  const state = store.getState();
  if (state.status === 'signedIn' && hasDashboardAccess(state.session)) return { ok: true };
  await store.signOut();
  return { ok: false, error: { kind: 'notFinance' } };
}
