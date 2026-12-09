import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Whether a screen reader (TalkBack, VoiceOver) is on. The decorative scenes that move without end
 * stand still then: they flood TalkBack with changes and it loses the focus (TG-833), and WCAG
 * 2.2.2 asks for a way to stop what moves for more than five seconds.
 *
 * On the web it is always false: react-native-web answers `true` to `isScreenReaderEnabled()`
 * whatever the person uses, which would freeze the scenes for everybody; there only the
 * `prefers-reduced-motion` of the system counts (`useReducedMotion`).
 */
export function useScreenReaderEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    let mounted = true;
    AccessibilityInfo.isScreenReaderEnabled()
      .then((value) => {
        if (mounted) setEnabled(value);
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setEnabled);
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  return enabled;
}
