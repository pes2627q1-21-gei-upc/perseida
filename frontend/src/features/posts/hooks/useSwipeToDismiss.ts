import { useCallback, useMemo, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, PanResponder } from 'react-native';

/** Drag down (px) that counts as a deliberate swipe to dismiss. */
const DISMISS_DISTANCE = 120;
/** Drag down (px) that claims the gesture; shorter ones are taps or jitter. */
const CLAIM_DISTANCE = 8;

/**
 * Swipe down to dismiss (TG-940). The gesture only runs while the list is at the top, so a
 * drag over a scrolled list keeps scrolling it. Spread `panHandlers` on the sheet and pass
 * `onScroll` to the list.
 */
export function useSwipeToDismiss(onDismiss: () => void) {
  // Only whether the list is at the top is kept: React re-renders when it flips, not on
  // every scroll frame.
  const [atTop, setAtTop] = useState(true);

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    setAtTop(event.nativeEvent.contentOffset.y <= 0);
  }, []);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          atTop && gesture.dy > CLAIM_DISTANCE && gesture.dy > Math.abs(gesture.dx),
        onPanResponderRelease: (_, gesture) => {
          if (atTop && gesture.dy > DISMISS_DISTANCE) onDismiss();
        },
      }),
    [atTop, onDismiss],
  );

  return { panHandlers: panResponder.panHandlers, onScroll };
}
