import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

/**
 * How many times the screen has been come back to. As a `key` it mounts the room anew, so nothing
 * of the last visit stays: a chat that refused the person would go on refusing after they follow
 * the event (TG-972).
 */
export function useVisit(): number {
  const isFocused = useIsFocused();
  const hasBeenFocused = useRef(false);
  const wasFocused = useRef(false);
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    if (isFocused && hasBeenFocused.current && !wasFocused.current) {
      setVisit((current) => current + 1);
    }
    if (isFocused) hasBeenFocused.current = true;
    wasFocused.current = isFocused;
  }, [isFocused]);
  return visit;
}
