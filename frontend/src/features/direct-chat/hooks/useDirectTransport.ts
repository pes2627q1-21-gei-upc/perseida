import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { type ServerFrame, useSocket } from '../../../shared/realtime';
import { socketAuth } from '../../auth/socketAuth';
import type { UseLiveTransport } from '../../chat/hooks/useLiveConversation';
import { moderationStatusUpdate } from '../../../shared/moderation/moderationStatus';
import type { ConversationOverview } from '../api/directChat';
import { asChatMessage, directEvent } from '../directMessages';
import { directChatKeys } from '../keys';

/**
 * The live channel of a direct conversation, for `useLiveConversation`: the user's private
 * channel (the server derives it from the session, so there is no room to join) filtered to
 * `conversationId`. What the person writes goes through the outbox (`dm.message`, TG-792), not
 * through here. Being open is what joining is for a private channel: `onJoined` runs every time
 * the socket becomes open, so the core catches the history up. It is a module-level hook, as the
 * core requires.
 */
export const useDirectTransport: UseLiveTransport = (handlers, joinAttempt, conversationId) => {
  const queryClient = useQueryClient();
  const { status, subscribePrivate, reconnect } = useSocket(socketAuth);

  // The latest handlers, without listening again on every render.
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    if (!conversationId || status !== 'open') return;
    const unsubscribe = subscribePrivate((frame: ServerFrame) => {
      const update = moderationStatusUpdate(frame);
      if (update) handlersRef.current.onModerationStatus?.(update);
      if (frame.type !== 'dm.message') return;
      const message = directEvent(frame.payload);
      if (!message || message.conversation_id !== conversationId) return;
      const other = queryClient
        .getQueryData<ConversationOverview[]>(directChatKeys.conversations)
        ?.find((row) => row.conversation_id === conversationId);
      const name =
        other?.other_user_id === message.sender_id ? (other.other_display_name ?? null) : null;
      handlersRef.current.onMessage(asChatMessage(message, name));
      void queryClient.invalidateQueries({ queryKey: directChatKeys.conversations });
    });
    // Listening is active: what was published before is in the history the core asks for now.
    handlersRef.current.onJoined?.();
    return unsubscribe;
    // `joinAttempt` is not read: changing it listens again and catches up again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, status, subscribePrivate, queryClient, joinAttempt]);

  return { status, reconnect };
};
