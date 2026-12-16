/**
 * The (app) layout reads the signed-in person (useCurrentUser, TG-66) from the QueryClient of its
 * provider. This gives a test that renders the layout a client of its own and answers
 * GET /api/users/me with the given profile (mockUserProfile by default; with null, the account
 * cannot be read); any other request fails as without network. Call it
 * inside a test or a beforeEach, so that jest.restoreAllMocks undoes the spy.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { jsonResponse, mockUserProfile, type UserProfile } from './profile';

export function currentUserProviders(profile: UserProfile | null = mockUserProfile) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (profile && new URL(url).pathname === '/api/users/me') return jsonResponse(profile);
    throw new TypeError('Network request failed');
  });
  function wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return { client, wrapper };
}
