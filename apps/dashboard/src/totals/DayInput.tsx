// The totals page's date field: the browser's own <input type="date">, which brings keyboard
// entry, a calendar, the user's locale format and screen-reader support without code of ours.
// Its value is always "YYYY-MM-DD", whatever it shows.
//
// Why a draft and a short wait: the input reports a change on every keystroke. Typing
// 28.10.2026 digit by digit passes through 02.10.2026, 28.01.2026 and years like 0202; going
// to each of those would fetch a day nobody asked for and fill the Back history with them.
// So typing only changes the draft, and the day is taken when the user stops for a moment
// (DAY_INPUT_SETTLE_MS), presses Enter, or leaves the field. Picking from the calendar is one
// change and lands after the same short wait.
import { useEffect, useEffectEvent, useState } from 'react';
import { acceptTypedDate } from './date';
import styles from './DayInput.module.css';

/** How long the field waits after the last change before it takes the day. */
export const DAY_INPUT_SETTLE_MS = 700;

export interface DayInputProps {
  id: string;
  /** The day the page shows. */
  date: string;
  /** Today in Berlin: the input's max. */
  today: string;
  /** Called with a valid day that differs from `date`. */
  onDate: (date: string) => void;
}

export function DayInput({ id, date, today, onDate }: DayInputProps) {
  const [draft, setDraft] = useState(date);

  // The day changed from outside (the buttons, Back): show it. State adjusted during render,
  // React's pattern for following a prop, so the field never shows the old day for a frame.
  const [shownDate, setShownDate] = useState(date);
  if (shownDate !== date) {
    setShownDate(date);
    setDraft(date);
  }

  // useEffectEvent: the timer calls the latest onDate without listing it as a dependency, so
  // a parent that passes a new function on every render (the minute poll re-renders the page)
  // does not restart the wait.
  const take = useEffectEvent((day: string) => onDate(day));

  // Take the draft once typing has paused.
  useEffect(() => {
    if (draft === date) return;
    const timer = setTimeout(() => {
      const accepted = acceptTypedDate(draft, today);
      if (accepted !== null) take(accepted);
    }, DAY_INPUT_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [draft, date, today]);

  /** Enter or leaving the field: take a valid draft now, or put the shown day back. */
  const settle = () => {
    const accepted = acceptTypedDate(draft, today);
    if (accepted === null) setDraft(date);
    else if (accepted !== date) onDate(accepted);
  };

  return (
    <input
      id={id}
      type="date"
      className={styles.input}
      value={draft}
      max={today}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={settle}
      onKeyDown={(event) => {
        if (event.key === 'Enter') settle();
      }}
    />
  );
}
