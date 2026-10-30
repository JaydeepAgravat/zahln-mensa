import { describe, expect, it } from 'vitest';
import { announcementFor } from './announcement';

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
