import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';

/**
 * Holds the back button of the browser while there are changes (TG-881). The browser cannot
 * refuse to go back, so one more step of the same page is added to the history: back spends it
 * instead of leaving. Returns `release`, which removes that step before running `then`.
 * It does nothing on a phone.
 */
export function useBrowserLeaveGuard(changed: boolean, onBack: () => void) {
  const armed = useRef(false);
  const pending = useRef<(() => void) | null>(null);
  const latest = useRef({ changed, onBack });
  useEffect(() => {
    latest.current = { changed, onBack };
  });

  const arm = useCallback(() => {
    window.history.pushState(window.history.state, '');
    armed.current = true;
  }, []);

  useFocusEffect(
    useCallback(() => {
      // A real browser; the web build rendered without a window has no events.
      if (Platform.OS !== 'web' || typeof window.addEventListener !== 'function') return undefined;
      const onPopState = () => {
        const then = pending.current;
        if (then) {
          pending.current = null;
          then();
          return;
        }
        if (!armed.current) return;
        armed.current = false;
        if (!latest.current.changed) {
          window.history.back();
          return;
        }
        arm();
        latest.current.onBack();
      };
      const onClose = (event: BeforeUnloadEvent) => {
        if (latest.current.changed) event.preventDefault();
      };
      window.addEventListener('popstate', onPopState);
      window.addEventListener('beforeunload', onClose);
      // Coming back to the screen with changes still in the draft: the cleanup below disarmed it.
      if (latest.current.changed && !armed.current) arm();
      return () => {
        window.removeEventListener('popstate', onPopState);
        window.removeEventListener('beforeunload', onClose);
        armed.current = false;
        pending.current = null;
      };
    }, [arm]),
  );

  useEffect(() => {
    if (Platform.OS === 'web' && window.history && changed && !armed.current) arm();
  }, [changed, arm]);

  return useCallback((then: () => void) => {
    if (!armed.current) {
      then();
      return;
    }
    armed.current = false;
    pending.current = then;
    window.history.back();
  }, []);
}
