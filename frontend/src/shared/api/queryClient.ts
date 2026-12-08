import { QueryClient } from '@tanstack/react-query';

import { PERSISTED_PREFIXES } from '../offline/queryPersistence';

/** Single TanStack Query client for the app. Each hook sets its own staleTime and retry. */
export const queryClient = new QueryClient();

// What was loaded can be read without connection (TG-66, criteri 6): the persisted queries stay in
// memory without a screen watching them, instead of leaving after the default 5 minutes.
for (const queryKey of PERSISTED_PREFIXES) {
  queryClient.setQueryDefaults(queryKey, { gcTime: Infinity });
}
