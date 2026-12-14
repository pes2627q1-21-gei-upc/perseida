import {
  type MutationState,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { offlineAware } from '../../../shared/api/offlineAware';
import { patchQueryData } from '../../../shared/api/patchQueryData';
import { AppError, errorMessage } from '../../../shared/errors';
import { chatKeys } from '../../chat/hooks/useChat';
import { sendOrQueue } from '../../offline/sendOrQueue';
import type { AstronomicalEvent } from '../api/getEvents';
import { listMySubscriptions, subscribe, unsubscribe } from '../api/subscriptions';
import { byStartThenId } from '../classifyEvents';
import { eventKeys, FIVE_MINUTES_MS, retryOnceIfTransient } from './useEvents';
import { achievementKeys } from '../../achievements/hooks/useMyAchievements';

/** Events the user of the session follows (TG-53), ordered by start like the API. */
export function useMySubscriptions() {
  return offlineAware(
    useQuery<AstronomicalEvent[], AppError>({
      queryKey: eventKeys.subscriptions(),
      queryFn: listMySubscriptions,
      staleTime: FIVE_MINUTES_MS,
      retry: retryOnceIfTransient,
    }),
  );
}

export interface SubscriptionToggle {
  event: AstronomicalEvent;
  /** Whether to follow the event (true) or stop following it (false). */
  subscribed: boolean;
}

/**
 * Follows or stops following an event. The subscriptions change at once (optimistic), go back
 * as they were if the API fails, and are asked again when it ends. Without connection, or when the
 * call fails for the network, the toggle goes to the outbox and resolves null (TG-66): the change
 * stays.
 */
export function useToggleSubscription() {
  const client = useQueryClient();
  const key = eventKeys.subscriptions();
  const mutationKey = toggleKey();

  return useMutation<void | null, AppError, SubscriptionToggle>({
    mutationKey,
    // Also offline: then it goes to the outbox instead of waiting paused.
    networkMode: 'always',
    mutationFn: ({ event, subscribed }) =>
      sendOrQueue(
        client,
        {
          kind: subscribed ? 'subscription.subscribe' : 'subscription.unsubscribe',
          resourceKey: event.id,
          payload: { event_id: event.id },
        },
        () => (subscribed ? subscribe(event.id) : unsubscribe(event.id)),
      ),
    onMutate: async ({ event, subscribed }) => {
      await client.cancelQueries({ queryKey: key });
      patchQueryData<AstronomicalEvent[]>(client, key, (current) =>
        toggled(current, event, subscribed),
      );
    },
    // Undo only this toggle, on the list as it is now: another one may still be in flight.
    onError: (_error, { event, subscribed }) => {
      patchQueryData<AstronomicalEvent[]>(client, key, (current) =>
        toggled(current, event, !subscribed),
      );
    },
    // Only when the last toggle ends: a refetch in between would undo the ones still in flight.
    // The rooms of the chat are the ones of the followed events.
    // Kept in the outbox (null), a refetch would bring the server as it was and undo the change.
    onSettled: async (result) => {
      if (result === null || client.isMutating({ mutationKey }) !== 1) return;
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: chatKeys.rooms }),
        // The event fites count the subscriptions (TG-862).
        client.invalidateQueries({ queryKey: achievementKeys.mine() }),
      ]);
    },
  });
}

/** Key of the follows and unfollows, to find them in the mutation cache. */
function toggleKey() {
  return [...eventKeys.subscriptions(), 'toggle'];
}

/**
 * Already translated message of the last try to follow or stop following each event, by its id,
 * if that try failed. The row of the list and the summary read the same one, from the mutation
 * cache: a new try, in either of them, clears it in both (review of the PR #218).
 */
export function useSubscriptionErrors(): ReadonlyMap<string, string> {
  const { t } = useTranslation();
  const tries = useMutationState({
    filters: { mutationKey: toggleKey() },
    select: (mutation) =>
      mutation.state as MutationState<void, AppError, SubscriptionToggle, unknown>,
  });
  // The cache keeps the tries in the order they started: the last one of each event wins.
  const last = new Map<string, (typeof tries)[number]>();
  for (const state of tries) if (state.variables) last.set(state.variables.event.id, state);
  const messages = new Map<string, string>();
  for (const [eventId, { status, error }] of last) {
    if (status !== 'error') continue;
    messages.set(
      eventId,
      error instanceof AppError
        ? errorMessage(t, error.code, error.retryable)
        : t('errors.INTERNAL_ERROR'),
    );
  }
  return messages;
}

/** The followed events with `event` in (`subscribed`) or out, in order of start. */
function toggled(
  current: AstronomicalEvent[] | undefined,
  event: AstronomicalEvent,
  subscribed: boolean,
): AstronomicalEvent[] | undefined {
  if (!current) return current;
  const others = current.filter((item) => item.id !== event.id);
  return subscribed ? [...others, event].sort(byStartThenId) : others;
}
