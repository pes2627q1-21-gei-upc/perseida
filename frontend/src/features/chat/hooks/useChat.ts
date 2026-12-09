import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { offlineAware } from '../../../shared/api/offlineAware';
import type { AppError } from '../../../shared/errors';
import {
  type ChatHistory,
  type ChatRoom,
  fetchMessages,
  listRooms,
  type RoomKind,
} from '../api/chat';

export const chatKeys = {
  all: ['chat'] as const,
  rooms: ['chat', 'rooms'] as const,
  room: (id: string) => [...chatKeys.all, 'room', id] as const,
  messages: (eventId: string) => [...chatKeys.all, 'messages', eventId] as const,
};

// One retry, and only when the error is transient (network, 408, 429, 5xx).
function retryOnceIfTransient(failureCount: number, error: AppError): boolean {
  return failureCount < 1 && error.retryable;
}

/** Rooms of the user, with their last message. Online only. */
export function useRooms() {
  return offlineAware(
    useQuery<ChatRoom[], AppError>({
      queryKey: chatKeys.rooms,
      queryFn: listRooms,
      retry: retryOnceIfTransient,
    }),
  );
}

/**
 * History of an event or outing chat, newest first, one page per cursor. Online only. `enabled`
 * waits for the room to be open: the history of a room that does not exist yet is a
 * CHAT_ROOM_NOT_FOUND.
 */
export function useRoomMessages(id: string, enabled = true, kind: RoomKind = 'event') {
  return offlineAware(
    useInfiniteQuery<
      ChatHistory,
      AppError,
      { pages: ChatHistory[]; pageParams: (string | undefined)[] },
      ReturnType<typeof chatKeys.messages>,
      string | undefined
    >({
      queryKey: chatKeys.messages(id),
      queryFn: ({ pageParam }) => fetchMessages(id, pageParam, kind),
      initialPageParam: undefined,
      getNextPageParam: (last) => last.next_cursor ?? undefined,
      enabled: !!id && enabled,
      retry: retryOnceIfTransient,
    }),
  );
}
