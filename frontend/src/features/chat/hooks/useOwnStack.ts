import { useFocusEffect, useNavigation } from 'expo-router';
import type { NavigationProp, ParamListBase } from 'expo-router/react-navigation';
import { useCallback } from 'react';

/**
 * A room opened from another tab does not pile up on what the chat stack already had: going back
 * from it would pop to an older room, or to the list, and leave the chat tab in the history, so
 * the back button of the summary would lead to the chat (TG-972). With `alone` the list goes too;
 * without it the list stays, to go back to it.
 */
export function useOwnStack(alone: boolean): void {
  const navigation = useNavigation<NavigationProp<ParamListBase>>();
  // On focus, not on mount: when the room mounts, the stack does not have it yet.
  useFocusEffect(
    useCallback(() => {
      const state = navigation.getState();
      if (!state) return;
      const current = state.routes[state.index];
      const routes = state.routes.filter(
        (route) => route.key === current.key || (!alone && route.name === 'index'),
      );
      if (routes.length === state.routes.length) return;
      navigation.reset({ ...state, routes, index: routes.length - 1 });
    }, [alone, navigation]),
  );
}
