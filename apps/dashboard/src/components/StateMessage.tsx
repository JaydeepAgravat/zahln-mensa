// A block that says why there is nothing (or something old) to show, with an optional action:
// the web twin of @mensa/ui's StateMessage in the apps. role="alert" for errors, so a screen
// reader speaks the sentence when it appears; a plain block otherwise.
import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import styles from './StateMessage.module.css';

export interface StateMessageProps {
  icon: IconName;
  message: string;
  /** A second, quieter line: what to do about it ("Check the id, or open it from a list"). */
  hint?: string;
  /** `error` is announced at once (role="alert") and drawn in the error colours. */
  tone?: 'error' | 'neutral';
  /** A button, e.g. "Try again". */
  action?: ReactNode;
}

export function StateMessage({ icon, message, hint, tone = 'neutral', action }: StateMessageProps) {
  return (
    <div className={[styles.block, styles[tone]].filter(Boolean).join(' ')}>
      {/* One alert for both lines, so a screen reader speaks the hint with the message. */}
      <div className={styles.text} role={tone === 'error' ? 'alert' : undefined}>
        <p className={styles.message}>
          <Icon name={icon} size={20} />
          {message}
        </p>
        {hint !== undefined && <p className={styles.hint}>{hint}</p>}
      </div>
      {action}
    </div>
  );
}
