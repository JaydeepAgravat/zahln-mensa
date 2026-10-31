// A round button that shows only an icon (Material 3's outlined icon button), for "Previous
// day" and "Next day". The icon is decorative (Icon is aria-hidden), so `label` is required
// and becomes the button's accessible name and its tooltip.
//
// `unavailable` instead of the `disabled` attribute: a disabled button drops keyboard focus.
// Pressing "Next day" until today would make the button disabled under the user's finger and
// send focus to the page's start. aria-disabled keeps the focus where it is, a screen reader
// says "dimmed" / "unavailable", and the click is ignored.
import type { ButtonHTMLAttributes } from 'react';
import { Icon, type IconName } from './Icon';
import styles from './IconButton.module.css';

export interface IconButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'children' | 'aria-label'
> {
  icon: IconName;
  /** The accessible name and tooltip ("Next day"). */
  label: string;
  /** Shown as unavailable and ignores clicks, but keeps focus. */
  unavailable?: boolean;
}

export function IconButton({
  icon,
  label,
  unavailable = false,
  className,
  onClick,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={[styles.iconButton, className].filter(Boolean).join(' ')}
      aria-label={label}
      title={label}
      aria-disabled={unavailable || undefined}
      onClick={(event) => {
        if (unavailable) return;
        onClick?.(event);
      }}
    >
      <Icon name={icon} size={24} />
    </button>
  );
}
