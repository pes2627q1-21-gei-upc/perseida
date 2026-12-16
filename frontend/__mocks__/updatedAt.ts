/**
 * TG-66 PR 5b: what the screens that show persisted data share in their tests of «updated on…»:
 * a fixed time for the data, the text it has to show and the change of connection.
 */
import { onlineManager } from '@tanstack/react-query';
import { act } from '@testing-library/react-native';

import i18n from '../src/shared/i18n';

export const UPDATED_AT = Date.parse('2026-12-04T21:30:00.000Z');

export function updatedAtText(at: number = UPDATED_AT): string {
  const date = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(at);
  return i18n.t('offline.updatedAt', { date });
}

/** The data that arrives while the spy lives is stamped with UPDATED_AT (TanStack uses Date.now). */
export function freezeUpdatedAt(): jest.SpyInstance {
  return jest.spyOn(Date, 'now').mockReturnValue(UPDATED_AT);
}

export async function setConnection(online: boolean): Promise<void> {
  const network = jest.requireMock('expo-network') as {
    setNetworkState: (state: { isConnected: boolean; isInternetReachable: boolean }) => void;
  };
  await act(async () => {
    network.setNetworkState({ isConnected: online, isInternetReachable: online });
    onlineManager.setOnline(online);
  });
}
