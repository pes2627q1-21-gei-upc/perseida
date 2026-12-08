import { useReducedMotion } from 'react-native-reanimated';

import { useScreenReaderEnabled } from './useScreenReaderEnabled';

/**
 * Whether the scenes that never stop (the lake, the meteors, a pulse) must stand still: the
 * system asks for reduced motion, or a screen reader is on. An endless animation makes
 * TalkBack lose the focus, and WCAG 2.2.2 asks to be able to stop what moves on its own (TG-833).
 */
export function useCalmMotion(): boolean {
  const reducedMotion = useReducedMotion();
  const screenReader = useScreenReaderEnabled();
  return reducedMotion || screenReader;
}
