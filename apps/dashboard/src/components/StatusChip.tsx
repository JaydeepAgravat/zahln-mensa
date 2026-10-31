// A status as a chip: the tone's container colour, the icon and the word. Used for a payment's
// status and for the reasons it needs attention; S9's detail page reuses it for refunds.
//
// The design system's rule: a status is never colour alone. The word says it to everyone, the
// icon helps a quick eye, the colour groups at a glance; in greyscale or for a colour-blind
// reader the word and the icon still carry it. The icon is aria-hidden (Icon), so a screen
// reader reads the word once ("Declined"), not "image, cancel, Declined".
//
// A <span>, not a button: the chip only shows, it does nothing when clicked.
import type { StatusStyle } from '@mensa/tokens';
import { chipColors } from './chip';
import { Icon } from './Icon';
import styles from './StatusChip.module.css';

export interface StatusChipProps {
  /** Tone and icon from @mensa/tokens (paymentStatus, attentionReason, …). */
  status: Pick<StatusStyle, 'tone' | 'icon'>;
  /** The translated word for the status (t(style.labelKey)). */
  label: string;
}

export function StatusChip({ status, label }: StatusChipProps) {
  return (
    <span className={styles.chip} style={chipColors(status.tone)}>
      <Icon name={status.icon} size={16} />
      {label}
    </span>
  );
}
