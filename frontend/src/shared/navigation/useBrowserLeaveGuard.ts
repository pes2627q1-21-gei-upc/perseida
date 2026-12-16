import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';

/**
 * Holds browser back while a screen has unsaved changes. Since the browser cannot refuse to go
 * back, one extra step of the current page is added to history; back spends it and asks the screen
 * what to do. Returns a release function that removes that step before running the action.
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
      // The web build can be rendered without a real browser window.
      if (
        Platform.OS !== 'web' ||
        typeof window === 'undefined' ||
        typeof window.addEventListener !== 'function'
      )
        return undefined;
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
    if (
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      window.history &&
      changed &&
      !armed.current
    )
      arm();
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
