import { QueryClient } from '@tanstack/react-query';

/**
 * Single TanStack Query client for the app. Each hook sets its own staleTime and retry.
 * Mutations run also without connection (TG-66): paused they would leave the button busy for as
 * long as there is no network. The ones that wait for it go through the outbox.
 */
export const queryClient = new QueryClient({
  defaultOptions: { mutations: { networkMode: 'always' } },
});
