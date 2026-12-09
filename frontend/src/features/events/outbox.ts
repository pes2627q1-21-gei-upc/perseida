import { registerExecutor } from '../../shared/offline/outbox';
import { chatKeys } from '../chat/hooks/useChat';
import { subscribe, unsubscribe } from './api/subscriptions';
import { eventKeys } from './hooks/useEvents';

/** Like the hook: the subscriptions, and the rooms of the chat (those of the followed events). */
const invalidates = () => [eventKeys.subscriptions(), chatKeys.rooms];

/** TG-66: what the outbox kept of the subscriptions is sent with the same API functions. */
export function registerSubscriptionExecutors(): void {
  registerExecutor('subscription.subscribe', {
    send: ({ payload }) => subscribe(payload.event_id as string),
    invalidates,
  });
  registerExecutor('subscription.unsubscribe', {
    send: ({ payload }) => unsubscribe(payload.event_id as string),
    invalidates,
  });
}
