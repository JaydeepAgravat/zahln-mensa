// A Material icon, drawn inline as SVG in the text colour.
//
// Decorative on purpose (aria-hidden): every icon in the dashboard stands next to a word that
// says the same thing ("Sign out", the error sentence, a status label), so a screen reader
// reads the word once instead of "image, logout, Sign out".
//
// dangerouslySetInnerHTML is safe here: the strings are SVG files from a pinned package, read
// at build time (icons.ts). Nothing a user or the server sends ever reaches it.
import styles from './Icon.module.css';
import { icons, type IconName } from './icons';

export interface IconProps {
  name: IconName;
  /** In CSS pixels. Default 20, the size Material uses inside buttons. */
  size?: number;
}

export function Icon({ name, size = 20 }: IconProps) {
  return (
    <span
      className={styles.icon}
      style={{ width: size, height: size }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: icons[name] }}
    />
  );
}

export type { IconName };
