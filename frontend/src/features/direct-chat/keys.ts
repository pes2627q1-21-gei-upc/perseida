/**
 * The query keys of the direct chat. They live here, not in the hook, so the outbox executor
 * (registered at start, outside React) can invalidate them without loading the hooks (TG-792).
 */
export const directChatKeys = {
  all: ['direct-chat'] as const,
  conversations: ['direct-chat', 'conversations'] as const,
  messages: (id: string) => ['direct-chat', 'messages', id] as const,
};
