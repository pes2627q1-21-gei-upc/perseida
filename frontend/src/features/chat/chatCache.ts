import type { InfiniteData } from '@tanstack/react-query';

import type { ChatHistory, ChatMessage } from './api/chat';
import {
  isModerationStatus,
  type ModerationStatus,
} from '../../shared/moderation/moderationStatus';

/** The cached history of a room: one page per request, page 0 the newest, newest first. */
export type ChatHistoryData = InfiniteData<ChatHistory, string | undefined>;

function contains(history: ChatHistoryData, id: string): boolean {
  return history.pages.some((page) => page.messages.some((message) => message.id === id));
}

/** Whether `a` goes before `b` in the history: newer `sent_at` first, then the bigger id. */
function isNewer(a: ChatMessage, b: ChatMessage): boolean {
  const difference = Date.parse(a.sent_at) - Date.parse(b.sent_at);
  return difference !== 0 ? difference > 0 : a.id > b.id;
}

/**
 * The history with a new message on its first page (TG-469), for a message that arrives by the
 * socket or is confirmed by the server. It goes where its `sent_at` puts it (newest first, the
 * bigger id first on a tie), since messages can arrive out of order. A message is known by its id:
 * one that is already there only takes its moderation status (withStatusOf); with the same status
 * the history is the same object, so nothing re-renders. Without a history there is nothing to add
 * to: the first fetch brings it anyway.
 */
export function addMessage(
  history: ChatHistoryData | undefined,
  message: ChatMessage,
): ChatHistoryData | undefined {
  if (!history) return history;
  if (contains(history, message.id)) return withStatusOf(history, message);
  return {
    ...history,
    pages: history.pages.map((page, index) => {
      if (index !== 0) return page;
      const at = page.messages.findIndex((other) => isNewer(message, other));
      const messages = [...page.messages];
      messages.splice(at < 0 ? messages.length : at, 0, message);
      return { ...page, messages };
    }),
  };
}

/** `messages` where the one with `id` takes `status` (TG-81); the same list if none changes. */
export function withModerationStatus(
  messages: ChatMessage[],
  id: string,
  status: ChatMessage['moderation_status'],
): ChatMessage[] {
  if (!messages.some((message) => message.id === id && message.moderation_status !== status))
    return messages;
  return messages.map((message) =>
    message.id === id ? { ...message, moderation_status: status } : message,
  );
}

/**
 * A message the history already has keeps its first copy, with the moderation status of the new
 * one (TG-81): its broadcast, approved, follows the pending ack. The same status leaves the
 * history as it was.
 */
function withStatusOf(history: ChatHistoryData, message: ChatMessage): ChatHistoryData {
  // The socket is not typed: a copy without a status the client knows changes nothing.
  if (!isModerationStatus(message.moderation_status)) return history;
  const pages = history.pages.map((page) => {
    const messages = withModerationStatus(page.messages, message.id, message.moderation_status);
    return messages === page.messages ? page : { ...page, messages };
  });
  return pages.some((page, index) => page !== history.pages[index])
    ? { ...history, pages }
    : history;
}

/**
 * How far each status is in the moderation of a message (TG-81). Approved and rejected are both
 * final (TG-812): neither takes the other's place.
 */
const PROGRESS: Record<ModerationStatus, number> = {
  pending: 0,
  in_review: 1,
  approved: 2,
  rejected: 2,
};

/**
 * The history where a message that is behind the verdict that already arrived for it takes that
 * verdict (TG-81): an answer read before the verdict does not take it back. One that is as far or
 * further is kept as it is. With nothing to change, the same history.
 */
export function withVerdicts(
  history: ChatHistoryData | undefined,
  verdicts: ReadonlyMap<string, ModerationStatus>,
): ChatHistoryData | undefined {
  if (!history || verdicts.size === 0) return history;
  const pages = history.pages.map((page) => {
    let messages = page.messages;
    for (const [id, status] of verdicts) {
      const behind = messages.some(
        (message) => message.id === id && PROGRESS[message.moderation_status] < PROGRESS[status],
      );
      if (behind) messages = withModerationStatus(messages, id, status);
    }
    return messages === page.messages ? page : { ...page, messages };
  });
  return pages.some((page, index) => page !== history.pages[index])
    ? { ...history, pages }
    : history;
}

/**
 * Every message of the history in one list, newest first. A refetch can move the cursor so that
 * two pages share a message: it is kept once, where it first appears.
 */
export function flattenMessages(history: ChatHistoryData | undefined): ChatMessage[] {
  const seen = new Set<string>();
  const messages: ChatMessage[] = [];
  for (const page of history?.pages ?? []) {
    for (const message of page.messages) {
      if (!seen.has(message.id)) {
        seen.add(message.id);
        messages.push(message);
      }
    }
  }
  return messages;
}
