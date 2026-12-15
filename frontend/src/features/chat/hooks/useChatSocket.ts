import { useEffect, useRef } from 'react';

import type { components } from '../../../shared/api/schema';
import type { AppError } from '../../../shared/errors';
import { errorOfFrame, useSocket } from '../../../shared/realtime';
import { socketAuth } from '../../auth/socketAuth';
import {
  type ModerationStatusUpdate,
  moderationStatusUpdate,
} from '../../../shared/moderation/moderationStatus';

export type ChatMessage = components['schemas']['ChatMessageResponse'];
/** What the server's ack of a sent message carries (ADR-0030, TG-64). */
export type SentChatMessage = Pick<ChatMessage, 'id' | 'sent_at' | 'moderation_status'> & {
  /** The address of the photo it carries, if any (TG-949). */
  image_url?: string;
};

export interface ChatSocketHandlers {
  /**
   * A message of the room, approved (TG-81): the moderation worker broadcasts it with no sender,
   * so the user's own also arrives here, with the id of its ack.
   */
  onMessage: (message: ChatMessage) => void;
  /** The server took the user out of the room (e.g. they left the event). */
  onRevoked: () => void;
  /** Joining the room failed (e.g. FORBIDDEN, CHAT_ROOM_NOT_FOUND, RATE_LIMITED). */
  onError?: (error: AppError) => void;
  /**
   * The server acknowledged joining the room (also after a reconnection or a new attempt): its
   * subscription is active, so from now on nothing published in the room is missed.
   */
  onJoined?: () => void;
  /** The verdict on a message of the user, from her private channel (TG-81). */
  onModerationStatus?: (update: ModerationStatusUpdate) => void;
}

/** How many message ids per room are remembered to discard the ones delivered twice. */
const SEEN_IDS_LIMIT = 200;

/**
 * Live chat over the shared WebSocket, in a `room` (`chat:<kind>:<id>` for an event or an outing). A new `joinAttempt` leaves the room and joins it
 * again (e.g. after the server refused to join it: the connection does not retry a refused join
 * by itself).
 */
export function useChatSocket(room: string, handlers: ChatSocketHandlers, joinAttempt = 0) {
  const { status, error, subscribe, subscribePrivate, reconnect } = useSocket(socketAuth);

  // The latest handlers, without leaving and joining the room again on every render.
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    // The ids already delivered in this room (a retried message may be published again).
    const seenIds = new Set<string>();
    return subscribe(room, (frame) => {
      const current = handlersRef.current;
      if (frame.id) {
        // Answers to the joins of this room (the answers of a send are the outbox executor's, TG-792):
        // a failed join or a join that is active.
        if (frame.type === 'error') current.onError?.(errorOfFrame(frame));
        else if (frame.type === 'subscribe') current.onJoined?.();
        return;
      }
      if (frame.type === 'message') {
        const message = frame.payload as ChatMessage;
        if (seenIds.has(message.id)) return;
        seenIds.add(message.id);
        if (seenIds.size > SEEN_IDS_LIMIT) {
          const oldest = seenIds.values().next();
          if (!oldest.done) seenIds.delete(oldest.value);
        }
        current.onMessage(message);
      } else if (frame.type === 'unsubscribe') current.onRevoked();
    });
    // `joinAttempt` is not read: changing it is what joins the room again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, subscribe, joinAttempt]);

  // The verdicts on what the user wrote arrive by her private channel, not by the room (TG-81).
  useEffect(
    () =>
      subscribePrivate((frame) => {
        const update = moderationStatusUpdate(frame);
        if (update) handlersRef.current.onModerationStatus?.(update);
      }),
    [subscribePrivate],
  );

  return { status, error, reconnect };
}
