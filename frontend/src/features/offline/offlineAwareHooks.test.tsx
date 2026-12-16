/**
 * TG-66 (review de la PR #239): `offlineAware` wraps every read hook. If one of them loses the
 * wrapper, its screen reads as empty without connection and no other test fails.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { useMyAchievements } from '../achievements/hooks/useMyAchievements';
import { useApodToday } from '../apod/hooks/useApodToday';
import { useRoomMessages, useRooms } from '../chat/hooks/useChat';
import { useRoomLive } from '../chat/hooks/useRoomLive';
import { useConversations, useDirectMessages } from '../direct-chat/hooks/useDirectChat';
import { useEventDetails } from '../events/hooks/useEventDetails';
import { useEventSearch } from '../events/hooks/useEventSearch';
import { useActiveEvents, useUpcomingEvents } from '../events/hooks/useEvents';
import { useMySubscriptions } from '../events/hooks/useSubscriptions';
import { useMeetingPoints } from '../meeting-points/hooks/useMeetingPoints';
import { useNotificationPreferences } from '../notifications/hooks/useNotificationPreferences';
import { useOuting, useOutings } from '../outings/hooks/useOutings';
import { useEventPosts } from '../posts/hooks/usePosts';
import { usePublicUser } from '../profile/hooks/usePublicUser';
import { useUserProfile } from '../profile/hooks/useUserProfile';
import { useQuizToday } from '../quiz/hooks/useQuiz';
import { useRecommendedZones } from '../zones/hooks/useRecommendedZones';

const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

type Case = readonly [name: string, use: () => { error: { code?: string } | null }];

const CASES: readonly Case[] = [
  ['useMyAchievements', () => useMyAchievements()],
  ['useApodToday', () => useApodToday('ca')],
  ['useRooms', () => useRooms()],
  ['useRoomMessages', () => useRoomMessages('room-1')],
  ['useRoomLive', () => useRoomLive('room-1')],
  ['useConversations', () => useConversations()],
  ['useDirectMessages', () => useDirectMessages('conversation-1')],
  ['useEventDetails', () => useEventDetails('event-1')],
  ['useEventSearch', () => useEventSearch({ categories: [], range: 7, near: null })],
  ['useActiveEvents', () => useActiveEvents()],
  ['useUpcomingEvents', () => useUpcomingEvents(7)],
  ['useMySubscriptions', () => useMySubscriptions()],
  ['useMeetingPoints', () => useMeetingPoints('study', { latitude: 41.4, longitude: 2.1 })],
  ['useNotificationPreferences', () => useNotificationPreferences()],
  ['useOutings', () => useOutings({})],
  ['useOuting', () => useOuting('outing-1')],
  ['useEventPosts', () => useEventPosts('event-1')],
  ['usePublicUser', () => usePublicUser('user-1')],
  ['useUserProfile', () => useUserProfile()],
  ['useQuizToday', () => useQuizToday('ca')],
  ['useRecommendedZones', () => useRecommendedZones({ latitude: 41.4, longitude: 2.1 })],
];

afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
});

describe('read hooks without connection (TG-66)', () => {
  it.each(CASES)('%s fails with NETWORK_ERROR when nothing is loaded', async (_name, use) => {
    onlineManager.setOnline(false);

    const { result } = await renderHook(use, { wrapper });

    expect(result.current.error?.code).toBe('NETWORK_ERROR');
  });
});
