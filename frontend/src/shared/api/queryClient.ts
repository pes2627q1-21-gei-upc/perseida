import { QueryClient } from '@tanstack/react-query';

import { PERSISTED_PREFIXES } from '../offline/queryPersistence';

/**
 * Single TanStack Query client for the app. Each hook sets its own staleTime and retry.
 * Mutations run also without connection (TG-66): paused they would leave the button busy for as
 * long as there is no network. The ones that wait for it go through the outbox.
 */
export const queryClient = new QueryClient({
  defaultOptions: { mutations: { networkMode: 'always' } },
});

// What was loaded can be read without connection (TG-66, criteri 6): the persisted queries stay in
// memory without a screen watching them, instead of leaving after the default 5 minutes.
for (const queryKey of PERSISTED_PREFIXES) {
  queryClient.setQueryDefaults(queryKey, { gcTime: Infinity });
}
