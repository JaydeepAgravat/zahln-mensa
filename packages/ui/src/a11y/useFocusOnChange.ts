// Moves the screen reader's focus to a view (e.g. the result heading on the student's pay
// screen) whenever `key` changes. A blind student then hears "Paid" at once, instead of the
// focus staying on the Pay button that is no longer there and having to swipe around to find
// the answer.
import { useEffect, type ComponentRef, type RefObject } from 'react';
import { AccessibilityInfo, Platform, type View } from 'react-native';

/**
 * Why wait: the effect runs right after React has committed the new screen, but the native
 * view is not necessarily in the accessibility tree yet, and TalkBack/VoiceOver put their own
 * focus on the new content a moment later. Focusing too early is lost or overridden; 500 ms
 * was reliable on the emulator and is still too short for a person to notice.
 */
const FOCUS_DELAY_MS = 500;

/**
 * Which event moves the screen reader. On Android, 'focus' sends TYPE_VIEW_FOCUSED: TalkBack
 * speaks the view's text for that event, then moves its own accessibility focus there and
 * speaks it again with the role ("Paid … / Paid … Heading", heard on the emulator).
 * 'viewHoverEnter' is what explore-by-touch sends; TalkBack moves its focus to the view and
 * reads it once, with the role. iOS has no such distinction: 'focus' is VoiceOver's own.
 */
const FOCUS_EVENT = Platform.OS === 'android' ? 'viewHoverEnter' : 'focus';

/**
 * `key`: null for "do nothing"; any other value focuses the view once, and again only when it
 * changes (so a re-render, a poll or the countdown can never pull the focus back).
 *
 * sendAccessibilityEvent(view, 'focus') is React Native's current API for this; the older
 * setAccessibilityFocus(reactTag) is deprecated and needs findNodeHandle, which the New
 * Architecture no longer recommends.
 */
export function useFocusOnChange(
  ref: RefObject<ComponentRef<typeof View> | null>,
  key: string | null,
): void {
  useEffect(() => {
    if (key === null) return;
    const timer = setTimeout(() => {
      if (ref.current !== null) AccessibilityInfo.sendAccessibilityEvent(ref.current, FOCUS_EVENT);
    }, FOCUS_DELAY_MS);
    // The screen changed again (or went away) before the delay: do not focus a stale view.
    return () => clearTimeout(timer);
  }, [ref, key]);
}
