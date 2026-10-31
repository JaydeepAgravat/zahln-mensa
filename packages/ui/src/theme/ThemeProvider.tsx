// Gives every screen the same colours, spacing and type through React context.
// Light only, on purpose (decided 29 Oct): no useColorScheme, no system theme. Switching to the
// dark tokens later is one change here (`colors: dark`).
import { light, spacing, type, type ColorRoles } from '@mensa/tokens';
import { createContext, useContext, type ReactNode } from 'react';

export interface Theme {
  colors: ColorRoles;
  spacing: typeof spacing;
  type: typeof type;
}

const theme: Theme = { colors: light, spacing, type };

const ThemeContext = createContext<Theme>(theme);

export function ThemeProvider({ children }: { children: ReactNode }) {
  // React 19: a context object is its own provider (no `.Provider` needed).
  return <ThemeContext value={theme}>{children}</ThemeContext>;
}

/** The current theme. */
export function useTheme(): Theme {
  return useContext(ThemeContext);
}
