import { type ComponentRef, type RefObject, useEffect } from 'react';
import { Platform, type Text } from 'react-native';

/**
 * On the web, when the page opens the focus goes to its heading, so a keyboard or a screen
 * reader starts at what the page is (WCAG 2.4.3). On the web the ref is the DOM node of the
 * heading, which is not focusable by default. On a phone it does nothing: the screen reader
 * starts at the back button, then the heading.
 */
export function useFocusOnWeb(ref: RefObject<ComponentRef<typeof Text> | null>, ready: boolean) {
  useEffect(() => {
    if (Platform.OS !== 'web' || !ready) return;
    const heading = ref.current as unknown as HTMLElement | null;
    if (!heading?.focus) return;
    heading.tabIndex = -1;
    heading.focus();
  }, [ref, ready]);
}
