import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
import { withSession } from '../../auth/api/authorized';

/** A minigame message of a direct chat (TG-97): the screen draws it as a card, not a bubble. */
export interface MinigameRef {
  kind: 'challenge' | 'result';
  challengeId: string;
}
export type ChatMessage = components['schemas']['ChatMessageResponse'] & {
  minigame?: MinigameRef;
};
export type ChatRoom = components['schemas']['ChatRoomResponse'];
export type ChatHistory = components['schemas']['ChatHistoryResponse'];

const PAGE_SIZE = 50;

function invalidResponse(status: number): AppError {
  // 2xx without a body: treat as an unusable response, not as a crash.
  return new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status, retryable: false });
}

/** The chat rooms of the user, each with its last message. */
export async function listRooms(): Promise<ChatRoom[]> {
  return withSession(async (headers) => {
    const { data, response } = await api.GET('/api/chat/rooms', { headers });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** What a room hangs from: an event (TG-466) or an outing (TG-668). */
export type RoomKind = ChatRoom['kind'];

/** Opens the room of an event or of an outing, creating it if needed (idempotent). */
export async function ensureRoom(id: string, kind: RoomKind = 'event'): Promise<ChatRoom> {
  return withSession(async (headers) => {
    const { data, response } =
      kind === 'outing'
        ? await api.PUT('/api/outings/{outing_id}/chat/room', {
            params: { path: { outing_id: id } },
            headers,
          })
        : await api.PUT('/api/events/{event_id}/chat/room', {
            params: { path: { event_id: id } },
            headers,
          });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/**
 * One page of history, newest first. `before` is the `next_cursor` of the previous page; `kind`
 * says whether `id` is the id of an event or of an outing.
 */
export async function fetchMessages(
  id: string,
  before?: string,
  kind: RoomKind = 'event',
): Promise<ChatHistory> {
  const query = before ? { limit: PAGE_SIZE, before } : { limit: PAGE_SIZE };
  return withSession(async (headers) => {
    const { data, response } =
      kind === 'outing'
        ? await api.GET('/api/outings/{outing_id}/chat/messages', {
            params: { path: { outing_id: id }, query },
            headers,
          })
        : await api.GET('/api/events/{event_id}/chat/messages', {
            params: { path: { event_id: id }, query },
            headers,
          });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}
