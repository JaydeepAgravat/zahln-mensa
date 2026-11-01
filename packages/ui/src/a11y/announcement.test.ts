import { describe, expect, it } from 'vitest';
import { announcementFor, spokenText } from './announcement';

describe('announcementFor', () => {
  it('speaks the first text', () => {
    expect(announcementFor(null, 'Sending your payment…')).toBe('Sending your payment…');
  });

  it('stays silent while the text is the same (re-renders, polls, the clock ticking)', () => {
    expect(announcementFor('Taking longer than usual', 'Taking longer than usual')).toBeNull();
  });

  it('speaks each change once: checking → taking longer → still being checked', () => {
    const shown = [
      'Checking your payment…',
      'Checking your payment…',
      'Taking longer than usual',
      'Taking longer than usual',
      'Still being checked',
      'Still being checked',
    ];
    const spoken: string[] = [];
    let last: string | null = null;
    for (const text of shown) {
      const speak = announcementFor(last, text);
      last = text;
      if (speak !== null) spoken.push(speak);
    }
    expect(spoken).toEqual([
      'Checking your payment…',
      'Taking longer than usual',
      'Still being checked',
    ]);
  });

  it('speaks a new retry attempt', () => {
    expect(announcementFor('Trying again, attempt 2 of 5', 'Trying again, attempt 3 of 5')).toBe(
      'Trying again, attempt 3 of 5',
    );
  });

  it('says nothing for an empty text', () => {
    expect(announcementFor(null, '')).toBeNull();
    expect(announcementFor('Less than a minute left to pay.', '')).toBeNull();
  });
});

describe('spokenText', () => {
  it('joins title and hint with a pause', () => {
    expect(spokenText(['No screen lock set up: confirm here', 'This phone has no PIN.'])).toBe(
      'No screen lock set up: confirm here. This phone has no PIN',
    );
  });

  it('adds no full stop after a part that already ends a sentence (no "..")', () => {
    expect(spokenText(['Sending your payment…', 'Trying again, attempt 2 of 5'])).toBe(
      'Sending your payment… Trying again, attempt 2 of 5',
    );
    expect(spokenText(['Done.', 'Next'])).toBe('Done. Next');
  });

  it('drops the full stop at the end: the reader adds its own pause before the role', () => {
    expect(spokenText(['Paid', '€2.50 · You can show this screen at the till.'])).toBe(
      'Paid. €2.50 · You can show this screen at the till',
    );
  });

  it('keeps an ellipsis at the end (it is not a full stop)', () => {
    expect(spokenText(['Checking your payment…'])).toBe('Checking your payment…');
  });

  it('skips missing and empty parts', () => {
    expect(spokenText(['Paid', undefined, '  '])).toBe('Paid');
    expect(spokenText([])).toBe('');
  });
});
