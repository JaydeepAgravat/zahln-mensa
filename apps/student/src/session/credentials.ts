// Where the app remembers WHO was signed in, so the next start can sign in again silently.
//
// Only the username is stored. The token is never stored: it lives in memory and dies with the
// app (it expires after about 5 minutes anyway). The password is not stored either: in this
// test environment it is a constant (see store.ts).
//
// An interface, so the session store never imports a native module: the app passes the
// SecureStore version (secureStoreCredentials.ts), tests pass memoryCredentials().

/** The one thing the session store needs to keep across app starts. */
export interface CredentialStore {
  /** The last signed-in username, or null when nobody is remembered. */
  getUsername(): Promise<string | null>;
  setUsername(username: string): Promise<void>;
  /** Forgets the username (sign out). */
  clear(): Promise<void>;
}

/** A CredentialStore in a variable, for tests. `initial` is a username stored "before start". */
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
