import { onlineManager } from '@tanstack/react-query';
import {
  addNetworkStateListener,
  getNetworkStateAsync,
  type NetworkState,
  useNetworkState,
} from 'expo-network';
import { useEffect } from 'react';

import { logOfflineError } from './logOfflineError';

export type Connectivity = 'online' | 'offline';

// While the state is still unknown it counts as online, so no false notice shows.
function toConnectivity({ isConnected, isInternetReachable }: NetworkState): Connectivity {
  const internetProbeFailed =
    process.env.EXPO_PUBLIC_E2E_BUILD !== 'true' && isInternetReachable === false;
  return isConnected === false || internetProbeFailed ? 'offline' : 'online';
}

let onlineManagerConnected = false;

/** TanStack Query pauses and resumes its queries and mutations with the network. */
function connectOnlineManager(): void {
  if (onlineManagerConnected) return;
  onlineManagerConnected = true;
  onlineManager.setEventListener((setOnline) => {
    const update = (state: NetworkState) => setOnline(toConnectivity(state) === 'online');
    getNetworkStateAsync()
      .then(update)
      .catch((error: unknown) => logOfflineError('NETWORK_STATE_READ_FAILED', error));
    const subscription = addNetworkStateListener(update);
    return () => subscription.remove();
  });
}

/** Whether the app is online (TG-66, criteri 1), read from expo-network. */
export function useConnectivity(): Connectivity {
  const state = useNetworkState();
  useEffect(connectOnlineManager, []);
  return toConnectivity(state);
}
