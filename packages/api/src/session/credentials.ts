// Where an app remembers WHO was signed in, so the next start can sign in again silently.
//
// Only the username is stored. The token is never stored: it lives in memory and dies with the
// app (it expires after about 5 minutes anyway). The password is never stored either: the
// session store keeps it in memory only (see store.ts).
//
// An interface, so the session store never imports a native module: each app passes its own
// (SecureStore in the student app, MMKV in the till, memory in the dashboard), tests pass
// memoryCredentials().

/** The one thing the session store needs to keep across app starts. */
export interface CredentialStore {
  /** The last signed-in username, or null when nobody is remembered. */
  getUsername(): Promise<string | null>;
  setUsername(username: string): Promise<void>;
  /** Forgets the username (sign out). */
  clear(): Promise<void>;
}

/**
 * A CredentialStore in a variable: for tests, and for an app that must forget the user when it
 * closes. `initial` is a username stored "before start".
 */
export function memoryCredentials(initial: string | null = null): CredentialStore {
  let username = initial;
  return {
    getUsername: () => Promise.resolve(username),
    setUsername: (value) => {
      username = value;
      return Promise.resolve();
    },
    clear: () => {
      username = null;
      return Promise.resolve();
    },
  };
}
