// The app's settings for talking to the API, read once at start from app.config.ts.
//
// expo-constants hands the JavaScript side a copy of the resolved Expo config
// (`Constants.expoConfig`): `extra` holds our own keys, `version` the app version. Its type for
// `extra` is "any object", so each value is checked here: a missing key fails at start with a
// message that says where to fix it, instead of as a confusing network error later.
import Constants from 'expo-constants';

export interface AppConfig {
  /** Server root, e.g. 'https://dev.zahln.de'. */
  apiBaseUrl: string;
  /** Our sandbox id at ZAHLN, sent as X-Candidate-Id on every request. */
  candidateId: string;
  /** app.config.ts `version`, sent as X-App-Version on every request. */
  appVersion: string;
}

function readExtra(key: 'apiBaseUrl' | 'candidateId'): string {
  // `unknown`, not the library's `any`: TypeScript then forces the checks below.
  const extra: unknown = Constants.expoConfig?.extra;
  const value: unknown =
    typeof extra === 'object' && extra !== null ? Reflect.get(extra, key) : undefined;
  if (typeof value !== 'string' || value === '') {
    throw new Error(`Missing extra.${key} in apps/student/app.config.ts.`);
  }
  return value;
}

function readVersion(): string {
  const version = Constants.expoConfig?.version;
  if (version === undefined || version === '') {
    throw new Error('Missing version in apps/student/app.config.ts.');
  }
  return version;
}

export const config: AppConfig = {
  apiBaseUrl: readExtra('apiBaseUrl'),
  candidateId: readExtra('candidateId'),
  appVersion: readVersion(),
};
