// Which custom properties colour a status chip, from @mensa/tokens' tone table. Pure, so the
// test proves every tone points at properties that m3.css really defines.
//
// The tone table names colour roles in camelCase ('warningContainer'), the way the Expo apps
// read them from the theme object; m3.css writes the same roles as custom properties in kebab
// case ('--md-sys-color-warning-container'). Deriving the names from toneRoles keeps the one
// table the single source: a tone that changed its colours there changes here too.
import { toneRoles, type StatusTone } from '@mensa/tokens';

/** 'onWarningContainer' → '--md-sys-color-on-warning-container'. */
export function colorVar(role: string): string {
  return `--md-sys-color-${role.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

/** The chip's background and text/icon colour for a tone, as `var(...)` values. */
export function chipColors(tone: StatusTone): { background: string; color: string } {
  const { container, onContainer } = toneRoles[tone];
  return { background: `var(${colorVar(container)})`, color: `var(${colorVar(onContainer)})` };
}
