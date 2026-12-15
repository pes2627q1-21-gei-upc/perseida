import type { ChatHistory, ChatMessage } from '../chat/api/chat';
import type { DirectHistory, DirectMessage } from './api/directChat';

/** A `dm.message` frame's payload, checked: the socket is not typed, so nothing is assumed. */
export function directEvent(value: Record<string, unknown> | undefined): DirectMessage | undefined {
  if (
    !value ||
    typeof value.id !== 'string' ||
    typeof value.conversation_id !== 'string' ||
    typeof value.sender_id !== 'string' ||
    typeof value.text !== 'string' ||
    typeof value.sent_at !== 'string'
  )
    return undefined;
  // A minigame message (TG-97) carries its kind and challenge; anything else is a text one.
  const minigame =
    (value.kind === 'minigame_challenge' || value.kind === 'minigame_result') &&
    typeof value.minigame_challenge_id === 'string';
  return {
    id: value.id,
    conversation_id: value.conversation_id,
    sender_id: value.sender_id,
    text: value.text,
    ...(typeof value.image_url === 'string' && { image_url: value.image_url }),
    sent_at: value.sent_at,
    // A live message is never hidden: moderation hides it later (TG-740).
    hidden: false,
    kind: minigame ? (value.kind as 'minigame_challenge' | 'minigame_result') : 'text',
    minigame_challenge_id: minigame ? (value.minigame_challenge_id as string) : null,
    // Only approved messages are delivered live (TG-81).
    moderation_status: 'approved',
  };
}

/** A direct message as the chat core reads it: the conversation is its room. */
export function asChatMessage(message: DirectMessage, name: string | null = null): ChatMessage {
  return {
    id: message.id,
    room_id: message.conversation_id,
    author: { id: message.sender_id, name },
    text: message.text,
    ...(message.image_url && { image_url: message.image_url }),
    sent_at: message.sent_at,
    hidden: message.hidden,
    moderation_status: message.moderation_status,
    // Only the minigame ones carry it (TG-97): a text message stays as it was.
    ...(message.kind !== 'text' &&
      message.minigame_challenge_id && {
        minigame: {
          kind: message.kind === 'minigame_challenge' ? 'challenge' : 'result',
          challengeId: message.minigame_challenge_id,
        },
      }),
  };
}

/** A page of the direct history as the chat core reads it. */
export function asChatHistory(page: DirectHistory): ChatHistory {
  return {
    messages: page.messages.map((message) => asChatMessage(message)),
    next_cursor: page.next_cursor,
  };
}
