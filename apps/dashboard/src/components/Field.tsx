// A labelled text input with an optional error line, wired for screen readers:
// - <label htmlFor> names the input, and clicking the label focuses it;
// - aria-invalid tells a screen reader the value is wrong;
// - aria-describedby points at the error text, which is read right after the label.
import { useId, type InputHTMLAttributes } from 'react';
import styles from './Field.module.css';
import { Icon } from './Icon';

export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  /** The error under the field; absent when the value is fine. */
  error?: string | undefined;
}

export function Field({ label, error, className, ...input }: FieldProps) {
  // A unique id per field, the same on every render, so label and error can point at the input.
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className={[styles.field, className].filter(Boolean).join(' ')}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <input
        {...input}
        id={id}
        className={styles.input}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      />
      {error && (
        <p id={errorId} className={styles.error}>
          <Icon name="error" size={16} />
          {error}
        </p>
      )}
    </div>
  );
}
