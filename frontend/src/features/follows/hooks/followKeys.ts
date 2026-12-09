/** The own follows live under [follows, me]: one prefix persists and invalidates them all. */
export const followKeys = {
  mine: () => ['follows', 'me'] as const,
  ids: () => [...followKeys.mine(), 'ids'] as const,
  counts: () => [...followKeys.mine(), 'counts'] as const,
};
