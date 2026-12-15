import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import { useActiveEvents } from '../../events/hooks/useEvents';
import type { PostImage } from '../../posts/api/posts';
import { createStory, deleteStory, listEventStories, type Story } from '../api/stories';
import { activeStories } from '../activeStories';

export const storyKeys = {
  all: ['stories'] as const,
  list: (eventId: string) => [...storyKeys.all, 'list', eventId] as const,
  seen: (userId: string | undefined) => [...storyKeys.all, 'seen', userId] as const,
};

/** The 24-hour photos of an event (TG-68). Online only. */
export function useEventStories(eventId: string) {
  return useQuery<Story[], AppError>({
    queryKey: storyKeys.list(eventId),
    queryFn: () => listEventStories(eventId),
    // One retry, and only when the error is transient (network, 408, 429, 5xx).
    retry: (failureCount, error) => failureCount < 1 && error.retryable,
  });
}

/** Stories of currently active events for the top of the community feed (TG-948). */
export function useFeedStories() {
  const events = useActiveEvents();
  const queries = useQueries({
    queries: (events.data ?? []).map(({ id }) => ({
      queryKey: storyKeys.list(id),
      queryFn: () => listEventStories(id),
      retry: (failureCount: number, error: AppError) => failureCount < 1 && error.retryable,
    })),
  });

  return activeStories(
    queries.flatMap((query, index) =>
      (query.data ?? []).map((story) => ({
        eventId: events.data![index]!.id,
        story,
      })),
    ),
  );
}

/** After a change the list of the event is fetched again: the server decides what is visible. */
function useInvalidateEventStories(eventId: string) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: storyKeys.list(eventId) });
}

export function useCreateStory(eventId: string) {
  const invalidate = useInvalidateEventStories(eventId);
  return useMutation<Story, AppError, PostImage>({
    mutationFn: (image) => createStory(eventId, image),
    onSuccess: invalidate,
  });
}

export function useDeleteStory(eventId: string) {
  const invalidate = useInvalidateEventStories(eventId);
  return useMutation<void, AppError, string>({
    mutationFn: deleteStory,
    // Also after a failure: a story that has expired meanwhile must leave the list.
    onSettled: invalidate,
  });
}
