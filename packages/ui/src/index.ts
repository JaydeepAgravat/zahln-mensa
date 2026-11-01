// Public API of @mensa/ui: the theme and the base components the two Expo apps (student, till)
// share. React Native only; the web dashboard draws plain DOM with the same tokens instead.
// Node-safe helpers (the key-value slice and the saved language) live in '@mensa/ui/storage',
// so Vitest tests can import them without loading react-native.
export { ThemeProvider, useTheme, type Theme } from './theme';
export { Button } from './components/Button';
export { StateMessage } from './components/StateMessage';
export { Chip, StatusChip, type KnownStatus } from './components/StatusChip';
export { LanguageSwitch } from './language/LanguageSwitch';
export { spokenText } from './a11y/announcement';
export { useAnnounceOnIos } from './a11y/useAnnounce';
export { useFocusOnChange } from './a11y/useFocusOnChange';
export { formatCountdown, useServerCountdown, useServerNow } from './time';
