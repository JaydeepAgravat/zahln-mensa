// The 4-point spacing scale. Every margin, padding and gap uses one of these, so screens line
// up without anyone measuring pixels. Values are density-independent pixels (dp) in React Native
// and CSS pixels on the web.
export const spacing = {
  /** Icon to its label, inside a chip. */
  xs: 4,
  /** Between related lines (amount and its caption). */
  sm: 8,
  /** Inside small components (chip padding, list row gap). */
  md: 12,
  /** The screen's side margin and the padding inside cards. */
  lg: 16,
  /** Between sections of a screen. */
  xl: 24,
  /** Above and below the main element of a screen (the amount, the result icon). */
  xxl: 32,
} as const;

export type SpacingStep = keyof typeof spacing;
