// Turns a failed sign-in into what a sign-in screen should say (the student's pick-user, the
// till's cashier list, the dashboard's login form). Pure, so it is unit-tested; each screen only
// maps each kind to a translated text.
import type { ApiFailure } from '../errors';
import { isAuthRejected } from './store';

export type SignInError =
  /** The server refused the username/password. Trying again will not help. */
  | { kind: 'wrongCredentials' }
  /** No answer (offline, timeout): the same tap may work in a moment. */
  | { kind: 'offline' }
  /** The server answered with some other problem; the code helps a bug report. */
  | { kind: 'problem'; code: string };

export function describeSignInFailure(failure: ApiFailure): SignInError {
  switch (failure.kind) {
    case 'http':
      return isAuthRejected(failure)
        ? { kind: 'wrongCredentials' }
        : { kind: 'problem', code: failure.problem.code };
    // No answer. Nobody cancels a sign-in today ('aborted'); if something does, "try again"
    // is still the right advice.
    case 'network':
    case 'timeout':
    case 'aborted':
      return { kind: 'offline' };
  }
}
