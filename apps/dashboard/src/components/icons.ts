// The Material icons the dashboard draws, as SVG source text.
//
// From @material-design-icons/svg (Apache-2.0): Google's Material Icons as one small SVG file
// each, the same glyphs as the MaterialIcons font the Expo apps use through @expo/vector-icons,
// so a status looks the same on the phone and on the web. Vite's `?raw` suffix imports a file
// as a plain string at build time; only the icons listed here end up in the bundle (a few
// hundred bytes each), unlike an icon font, which ships every glyph.
//
// The keys use the Expo apps' spelling (hyphens, 'check-circle'), so the status styles in
// @mensa/tokens name icons the same way on both platforms; the files use underscores.
import type { StatusIcon } from '@mensa/tokens';
import arrowBack from '@material-design-icons/svg/filled/arrow_back.svg?raw';
import cancel from '@material-design-icons/svg/filled/cancel.svg?raw';
import checkCircle from '@material-design-icons/svg/filled/check_circle.svg?raw';
import chevronLeft from '@material-design-icons/svg/filled/chevron_left.svg?raw';
import chevronRight from '@material-design-icons/svg/filled/chevron_right.svg?raw';
import download from '@material-design-icons/svg/filled/download.svg?raw';
import error from '@material-design-icons/svg/filled/error.svg?raw';
import errorOutline from '@material-design-icons/svg/filled/error_outline.svg?raw';
import helpOutline from '@material-design-icons/svg/filled/help_outline.svg?raw';
import hourglassEmpty from '@material-design-icons/svg/filled/hourglass_empty.svg?raw';
import hourglassTop from '@material-design-icons/svg/filled/hourglass_top.svg?raw';
import lock from '@material-design-icons/svg/filled/lock.svg?raw';
import logout from '@material-design-icons/svg/filled/logout.svg?raw';
import refresh from '@material-design-icons/svg/filled/refresh.svg?raw';
import schedule from '@material-design-icons/svg/filled/schedule.svg?raw';
import search from '@material-design-icons/svg/filled/search.svg?raw';
import searchOff from '@material-design-icons/svg/filled/search_off.svg?raw';
import sync from '@material-design-icons/svg/filled/sync.svg?raw';
import timerOff from '@material-design-icons/svg/filled/timer_off.svg?raw';
import today from '@material-design-icons/svg/filled/today.svg?raw';

/** The status icons; `satisfies` makes a new StatusIcon in @mensa/tokens a compile error here. */
const statusIcons = {
  cancel,
  'check-circle': checkCircle,
  'error-outline': errorOutline,
  'help-outline': helpOutline,
  'hourglass-empty': hourglassEmpty,
  'hourglass-top': hourglassTop,
  schedule,
  sync,
  'timer-off': timerOff,
} as const satisfies Record<StatusIcon, string>;

export const icons = {
  ...statusIcons,
  /** Error messages (the login form). */
  error,
  /** Sign out. */
  logout,
  /** The totals page: previous day, next day, today. */
  'chevron-left': chevronLeft,
  'chevron-right': chevronRight,
  today,
  /** "Try again" after a failed load. */
  refresh,
  /** The payment search's submit button. */
  search,
  /** The payment search's "Export CSV" (S10). */
  download,
  /** The payment detail: "Back to the list", "Payment not found", "may not see this payment". */
  'arrow-back': arrowBack,
  'search-off': searchOff,
  lock,
} as const;

export type IconName = keyof typeof icons;
