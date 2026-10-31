// One figure of a summary: a label, a big value and optional lines under it ("10 payments").
// It renders a <dt>/<dd> group wrapped in a <div>, so it must sit inside a <dl> (HTML allows a
// <div> around each name-value group). A screen reader then reads "Gross, 44,20 €, 10 payments"
// as one term with its description, instead of three unrelated lines.
import type { ReactNode } from 'react';
import styles from './Card.module.css';

export interface CardProps {
  label: string;
  value: string;
  /** Lines under the value: a count, a hint. */
  details?: readonly ReactNode[];
  /** `outlined` sets a figure apart from the others (pending is not in the gross). */
  variant?: 'filled' | 'outlined';
}

export function Card({ label, value, details = [], variant = 'filled' }: CardProps) {
  return (
    <div className={[styles.card, styles[variant]].filter(Boolean).join(' ')}>
      <dt className={styles.label}>{label}</dt>
      <dd className={styles.value}>{value}</dd>
      {details.map((detail, index) => (
        // The details never reorder; the index is a stable key here.
        <dd key={index} className={styles.detail}>
          {detail}
        </dd>
      ))}
    </div>
  );
}
