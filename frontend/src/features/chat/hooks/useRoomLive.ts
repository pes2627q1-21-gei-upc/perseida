import { useQuery } from '@tanstack/react-query';

import { offlineAware } from '../../../shared/api/offlineAware';
import type { AppError } from '../../../shared/errors';
import { type ChatRoom, ensureRoom, type RoomKind } from '../api/chat';
import { chatKeys, useRoomMessages } from './useChat';
import { useChatSocket } from './useChatSocket';
import { type UseLiveTransport, useLiveConversation } from './useLiveConversation';

/** The live channel of an event or an outing: its socket room (`chat:<kind>:<id>`), joined as is. */
const useRoomTransport: UseLiveTransport = (handlers, joinAttempt, room) =>
  useChatSocket(room, handlers, joinAttempt);

// One retry, and only when the error is transient (network, 408, 429, 5xx).
function retryOnceIfTransient(failureCount: number, error: AppError): boolean {
  return failureCount < 1 && error.retryable;
}

/**
 * The room of an event or of an outing (TG-668), live (TG-469): opens it (PUT), loads its
 * history and joins its live room `chat:<kind>:<id>`. How it works is in useLiveConversation.
 */
export function useRoomLive(id: string, kind: RoomKind = 'event') {
  const room = offlineAware(
    useQuery<ChatRoom, AppError>({
      queryKey: chatKeys.room(id),
      queryFn: () => ensureRoom(id, kind),
      retry: retryOnceIfTransient,
    }),
  );
  const history = useRoomMessages(id, room.isSuccess, kind);
  return useLiveConversation({
    room,
    history,
    historyKey: chatKeys.messages(id),
    useTransport: useRoomTransport,
    transportTarget: `chat:${kind}:${id}`,
    outboxKind: 'chat.message',
    outingId: kind === 'outing' ? id : undefined,
  });
}
