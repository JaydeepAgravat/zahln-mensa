// The dashboard's button: a real <button>, so Enter and Space, focus and the screen-reader
// role come from the browser. Material 3's filled (the one main action) and outlined (the
// rest) styles, in two heights.
import type { ButtonHTMLAttributes } from 'react';
import styles from './Button.module.css';
import { Icon, type IconName } from './Icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'filled' | 'outlined';
  /** large: 48 px tall, for the form's one main action; medium: 40 px, M3's default. */
  size?: 'medium' | 'large';
  /** A Material icon before the label. */
  icon?: IconName;
  /**
   * Shows the button as busy and ignores clicks, but keeps it focusable. A `disabled` button
   * would drop keyboard focus to the page and hide it from screen readers mid-action.
   */
  busy?: boolean;
}

export function Button({
  variant = 'filled',
  size = 'medium',
  icon,
  busy = false,
  className,
  children,
  onClick,
  // type="button" by default: an HTML button inside a form submits it unless told otherwise,
  // so every submit button must say type="submit" on purpose.
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={[styles.button, styles[variant], styles[size], className]
        .filter(Boolean)
        .join(' ')}
      aria-disabled={busy || undefined}
      onClick={(event) => {
        if (busy) {
          // Also stops a type="submit" button from submitting the form again.
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    >
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  );
}
