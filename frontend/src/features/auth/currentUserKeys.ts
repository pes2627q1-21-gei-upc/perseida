/** The cache keys of who is signed in, apart from the hook so a module can read them alone. */
export const currentUserKeys = {
  all: ['users'] as const,
  me: () => [...currentUserKeys.all, 'me'] as const,
};
