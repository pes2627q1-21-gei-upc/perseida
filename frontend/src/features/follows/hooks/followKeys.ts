export type FollowListKind = 'followers' | 'following';

/** The own follows live under [follows, me]: one prefix persists and invalidates them all. */
export const followKeys = {
  mine: () => ['follows', 'me'] as const,
  ids: () => [...followKeys.mine(), 'ids'] as const,
  /** Per person: the counters of another account on the same device are not these. */
  counts: (userId: string) => [...followKeys.mine(), 'counts', userId] as const,
  /** The prefix of every list of followers and followed, to invalidate them all at once. */
  lists: () => ['follows', 'list'] as const,
  /** The lists of any user, apart from the own follows: they are not persisted. */
  list: (kind: FollowListKind, userId: string) => ['follows', 'list', kind, userId] as const,
};
