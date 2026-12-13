import { type InfiniteData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import {
  type BestPhoto,
  getBestPhoto,
  type PostPage,
  votePhoto,
  withdrawPhotoVote,
} from '../api/posts';
import { withVote } from '../photoVotes';
import { changePosts, postKeys } from './usePosts';

export const photoVoteKeys = {
  best: postKeys.best,
};

/** The most voted photo of the event (TG-67). Online only. */
export function useBestPhoto(eventId: string) {
  return useQuery<BestPhoto, AppError>({
    queryKey: photoVoteKeys.best(eventId),
    queryFn: () => getBestPhoto(eventId),
    retry: (failureCount, error) => failureCount < 1 && error.retryable,
  });
}

/**
 * Votes a photo (`postId`) or withdraws the vote (null). The list shows it at once and goes
 * back as it was if the server refuses it; then the list and the best photo are read again.
 * Online only: without connection it fails at once and nothing is kept (TG-67).
 */
export function useVotePhoto(eventId: string) {
  const client = useQueryClient();
  const listKey = postKeys.list(eventId);
  return useMutation<void, AppError, string | null, { before?: InfiniteData<PostPage> }>({
    networkMode: 'always',
    // One queue per event for every chip: two votes in a row reach the server in order, so the
    // one kept is the last the person chose (review of PR #286).
    scope: { id: `photo-vote:${eventId}` },
    mutationFn: (postId) =>
      postId === null ? withdrawPhotoVote(eventId) : votePhoto(eventId, postId),
    onMutate: async (postId) => {
      await client.cancelQueries({ queryKey: listKey });
      const before = client.getQueryData<InfiniteData<PostPage>>(listKey);
      changePosts(client, eventId, (items) => withVote(items, postId));
      return { before };
    },
    onError: (_error, _postId, context) => {
      if (context?.before) client.setQueryData(listKey, context.before);
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: listKey });
      void client.invalidateQueries({ queryKey: photoVoteKeys.best(eventId) });
    },
  });
}
