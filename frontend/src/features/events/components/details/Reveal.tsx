import { type ReactNode, useEffect } from 'react';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { duration, spacing } from '../../../../shared/theme';

/** The sections after the fourth come in with the fourth: the whole entrance stays under `duration.slow`. */
export const MAX_STAGGER_INDEX = 3;

/** Wait before the section number `index` comes in. */
export function revealDelay(index: number) {
  return Math.min(index, MAX_STAGGER_INDEX) * (duration.fast / 2);
}

interface Props {
  children: ReactNode;
  /** Position of the section on the page; the earlier ones come in first. */
  index?: number;
}

/**
 * Entrance of a section of the page: it fades in and rises one step. Only opacity and a
 * translation, on the UI thread, with an ease-out (the same curve as the sheet of an event).
 * With reduced motion it is already in its place: nothing changes state, so nothing moves.
 */
export function Reveal({ children, index = 0 }: Props) {
  const reduceMotion = useReducedMotion();
  const shown = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    if (reduceMotion) return;
    shown.value = withDelay(
      revealDelay(index),
      withTiming(1, { duration: duration.base, easing: Easing.out(Easing.cubic) }),
    );
  }, [reduceMotion, shown, index]);

  const enter = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateY: (1 - shown.value) * spacing.md }],
  }));

  return (
    <Animated.View testID="reveal" style={enter}>
      {children}
    </Animated.View>
  );
}
