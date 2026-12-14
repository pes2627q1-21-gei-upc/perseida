/**
 * The query keys of the chat. They live here, not in the hook, so the outbox executor (registered
 * at start, outside React) can invalidate them without loading the hooks (TG-865).
 */
export const chatKeys = {
  all: ['chat'] as const,
  rooms: ['chat', 'rooms'] as const,
  room: (id: string) => [...chatKeys.all, 'room', id] as const,
  messages: (eventId: string) => [...chatKeys.all, 'messages', eventId] as const,
};
