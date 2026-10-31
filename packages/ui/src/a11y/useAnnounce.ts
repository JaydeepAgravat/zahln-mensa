// Speaks a status line once per change on iOS. Android needs no code for this: the view that
// shows the text has accessibilityLiveRegion="polite", and TalkBack reads a live region by
// itself when its text changes. iOS has no live regions, so there we ask VoiceOver directly.
// Doing both on Android would make TalkBack say every change twice.
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { announcementFor } from './announcement';

/** `text`: what the screen shows now; '' when there is nothing to say. */
export function useAnnounceOnIos(text: string): void {
  // A ref, not the effect's dependency alone: React's StrictMode runs effects twice on mount in
  // development, and the ref (which survives that) stops the second run from speaking again.
  const lastSpoken = useRef<string | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const speak = announcementFor(lastSpoken.current, text);
    lastSpoken.current = text;
    if (speak !== null) AccessibilityInfo.announceForAccessibility(speak);
  }, [text]);
}
