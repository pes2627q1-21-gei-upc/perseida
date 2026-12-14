import { type QueryKey, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';

import { moderationStatusUpdate } from '../../../shared/moderation/moderationStatus';
import { useSocket } from '../../../shared/realtime';
import { socketAuth } from '../../auth/socketAuth';
import { feedKeys } from './useFeed';
import { postKeys } from './usePosts';

function usePostModerationInvalidation(queryKey: QueryKey) {
  const queryClient = useQueryClient();
  const { status, subscribePrivate } = useSocket(socketAuth);
  useEffect(
    () =>
      subscribePrivate((frame) => {
        if (moderationStatusUpdate(frame)?.content_type !== 'post') return;
        void queryClient.invalidateQueries({ queryKey });
      }),
    [queryClient, queryKey, subscribePrivate],
  );
  // Undefined at first, so that starting with the socket already open counts as an opening.
  const previousStatus = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (status === 'open' && previousStatus.current !== 'open') {
      void queryClient.invalidateQueries({ queryKey });
    }
    previousStatus.current = status;
  }, [queryClient, queryKey, status]);
}

const FEED_QUERY_KEY = feedKeys.feed();

/**
 * The verdict on a post of the user arrives by her private channel (TG-81): the posts of the
 * event are read again, so she sees its new status. The pub/sub keeps nothing, so a verdict sent
 * before this starts listening, or while the socket is closed, would be lost: the posts are also
 * read again each time the socket is open with this listening (on start and on reconnecting).
 */
export function usePostModerationUpdates(eventId: string) {
  const queryKey = useMemo(() => postKeys.list(eventId), [eventId]);
  usePostModerationInvalidation(queryKey);
}

/**
 * Same real-time verdict handling for the general community feed (TG-860), so an author sees her
 * pending post transition to approved or rejected without reloading the screen.
 */
export function useFeedModerationUpdates() {
  usePostModerationInvalidation(FEED_QUERY_KEY);
}
