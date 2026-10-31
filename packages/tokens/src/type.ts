// A few roles from the Material 3 type scale (sizes in dp/px, from m3.material.io).
// No fontFamily on purpose: the Expo apps use the system font (Roboto on Android, San Francisco
// on iOS, the browser's sans-serif for the till on the web), which is also what the design system
// asks for (never Google Sans). The web dashboard sets Roboto itself, self-hosted (global.css).
// scripts/generate.mjs also writes these values into m3.css for the dashboard.
// fontWeight is a string because React Native's TextStyle only accepts '400', '500', ...

export interface TypeRole {
  fontSize: number;
  lineHeight: number;
  fontWeight: '400' | '500';
  letterSpacing: number;
}

export const type = {
  /** The amount on the pay and result screens. */
  displaySmall: { fontSize: 36, lineHeight: 44, fontWeight: '400', letterSpacing: 0 },
  /** Screen titles. */
  headlineSmall: { fontSize: 24, lineHeight: 32, fontWeight: '400', letterSpacing: 0 },
  /** Card and dialog titles. */
  titleLarge: { fontSize: 22, lineHeight: 28, fontWeight: '400', letterSpacing: 0 },
  /** List row titles (the meal name in history). */
  titleMedium: { fontSize: 16, lineHeight: 24, fontWeight: '500', letterSpacing: 0.15 },
  /** Main body text. */
  bodyLarge: { fontSize: 16, lineHeight: 24, fontWeight: '400', letterSpacing: 0.5 },
  /** Secondary text: captions, timestamps. */
  bodyMedium: { fontSize: 14, lineHeight: 20, fontWeight: '400', letterSpacing: 0.25 },
  /** Button labels. */
  labelLarge: { fontSize: 14, lineHeight: 20, fontWeight: '500', letterSpacing: 0.1 },
  /** Status chip labels. */
  labelMedium: { fontSize: 12, lineHeight: 16, fontWeight: '500', letterSpacing: 0.5 },
} as const satisfies Record<string, TypeRole>;

export type TypeRoleName = keyof typeof type;
