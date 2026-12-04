import { useCallback, type ComponentRef, type RefObject } from 'react';
import { useFocusEffect } from 'expo-router';
import { Platform, type Text } from 'react-native';

/**
 * On the web, when the page opens or regains focus, focus goes to its heading so a keyboard or a
 * screen reader starts at the new page (WCAG 2.4.3). On a phone it does nothing: the screen
 * reader starts at the back button, then the heading.
 */
export function useFocusOnWeb(ref: RefObject<ComponentRef<typeof Text> | null>, ready: boolean) {
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'web' || !ready) return;
      const heading = ref.current as unknown as HTMLElement | null;
      if (!heading?.focus) return;
      heading.tabIndex = -1;
      heading.focus();
    }, [ref, ready]),
  );
}
