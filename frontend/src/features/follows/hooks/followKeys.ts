/** The own follows live under [follows, me]: one prefix persists and invalidates them all. */
export const followKeys = {
  mine: () => ['follows', 'me'] as const,
  ids: () => [...followKeys.mine(), 'ids'] as const,
  /** Per person: the counters of another account on the same device are not these. */
  counts: (userId: string) => [...followKeys.mine(), 'counts', userId] as const,
};
