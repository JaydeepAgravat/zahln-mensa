// Where to go after the login: the page the user asked for before the route guard sent them
// to /login (it passes the path in the navigation state), or the daily totals.

export const HOME_PATH = '/totals';

/**
 * The path to return to, from the login page's navigation state. Only our own paths count:
 * a value that is not a string starting with one '/' (e.g. '//evil.example' or
 * 'https://evil.example') is ignored, so nobody can craft a link that sends a freshly signed-in
 * user off to another site. '/login' itself would only loop back here.
 */
export function returnPath(state: unknown): string {
  if (typeof state !== 'object' || state === null || !('from' in state)) return HOME_PATH;
  const from = state.from;
  if (typeof from !== 'string') return HOME_PATH;
  if (!from.startsWith('/') || from.startsWith('//') || from.startsWith('/\\')) return HOME_PATH;
  if (from === '/login' || from.startsWith('/login?')) return HOME_PATH;
  return from;
}
