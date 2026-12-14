import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

/**
 * A number that changes each time the screen is looked at again. The tab layout keeps the hidden
 * routes mounted, so a form keyed with it does not keep what was typed the time before (TG-868).
 */
export function useVisit() {
  const [visit, setVisit] = useState(0);
  useFocusEffect(useCallback(() => setVisit((current) => current + 1), []));
  return visit;
}
