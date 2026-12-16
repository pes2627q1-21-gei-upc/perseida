import { safeHttpsUrl } from '../../shared/security/safeUrl';
import type { ConversationOverview } from './api/directChat';
import type { ConversationView, DirectListEntry } from './types';

// One single place for the letter of an avatar (ADR-0030: shared does not import features).
export { initialOf } from '../../shared/ui/initialOf';

export type PreviewKind = 'none' | 'mine' | 'theirs';

/** Who wrote the last message of a conversation, or none if it is still empty. */
export function previewKind(lastMessage: ConversationView['lastMessage']): PreviewKind {
  if (!lastMessage) return 'none';
  return lastMessage.fromMe ? 'mine' : 'theirs';
}

/** The translate function of i18next, as far as these helpers need it. */
export type Translate = (key: string, options?: Record<string, unknown>) => string;

/** The line of the last message: its text («Tu: …» if mine), or «no messages yet». */
export function previewText(t: Translate, lastMessage: ConversationView['lastMessage']): string {
  if (!lastMessage) return t('directChat.noMessages');
  const text = lastMessage.hidden ? t('chat.message.hidden') : lastMessage.preview;
  return previewKind(lastMessage) === 'mine' ? t('directChat.you', { text }) : text;
}

/**
 * What a screen reader says of the row, in the order of importance: who, how many unread, if it
 * is blocked, the last message and when it was sent. The count is the real one, never «99+».
 */
export function conversationLabel(
  t: Translate,
  { otherUser, lastMessage, unreadCount, blockedByMe }: ConversationView,
  time: string | undefined,
): string {
  const preview = previewText(t, lastMessage);
  return [
    t('directChat.conversationWith', { name: otherUser.displayName }),
    unreadCount > 0 ? t('directChat.unread', { count: unreadCount }) : undefined,
    blockedByMe ? t('directChat.blocked') : undefined,
    lastMessage ? t('directChat.lastMessage', { text: preview }) : preview,
    time,
  ]
    .filter(Boolean)
    .join(', ');
}

// A minigame message is stored in the language of whoever receives it (TG-97):
// the app writes its preview in the language of the session.
const MINIGAME_PREVIEW = {
  minigame_challenge: 'directChat.list.minigameChallenge',
  minigame_result: 'directChat.list.minigameResult',
} as const;

/** The text of the row: the minigame card, the photo when there is no text, or the text itself. */
function previewOf(t: Translate, row: ConversationOverview): string {
  const kind = row.last_message_kind;
  if (kind && kind !== 'text') return t(MINIGAME_PREVIEW[kind]);
  const preview = row.last_message_preview ?? '';
  return preview === '' && row.last_message_has_image ? t('directChat.list.photo') : preview;
}

/** A conversation of the API as a row of the list of chats; `meId` tells my messages apart. */
export function conversationEntry(
  t: Translate,
  row: ConversationOverview,
  meId: string,
): DirectListEntry {
  const avatarUrl = row.other_avatar_url ? safeHttpsUrl(row.other_avatar_url) : undefined;
  return {
    kind: 'direct',
    id: row.conversation_id,
    startsAt: row.created_at,
    otherUser: {
      id: row.other_user_id,
      displayName: row.other_display_name || t('directChat.list.unknownUser'),
      ...(avatarUrl ? { avatarUrl } : {}),
    },
    ...(row.last_message_preview !== null && row.last_message_at !== null
      ? {
          lastMessage: {
            preview: previewOf(t, row),
            sentAt: row.last_message_at,
            fromMe: row.last_message_sender_id === meId,
            hidden: row.last_message_hidden,
          },
        }
      : {}),
    unreadCount: row.unread_count,
    blockedByMe: row.blocked_by_me,
  };
}
