import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { makeStory, STORY_EVENT_ID } from '../../../../__mocks__/stories';
import { saveTokens } from '../../auth/tokenStorage';
import {
  storyKeys,
  useCreateStory,
  useDeleteStory,
  useEventStories,
  useFeedStories,
} from './useStories';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const PHOTO = { uri: 'file:///photo.jpg', name: 'photo.jpg', type: 'image/jpeg' };
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Records the method of every request and answers with `respond`. */
function mockFetch(respond: (method: string) => Response) {
  const methods: string[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    methods.push(request.method);
    return respond(request.method);
  });
  return methods;
}

/** The list hook next to a mutation, to see whether the mutation refreshes the list. */
async function renderWithList<T>(useMutationHook: () => T) {
  const view = await renderHook(
    () => ({ list: useEventStories(STORY_EVENT_ID), mutation: useMutationHook() }),
    { wrapper },
  );
  await waitFor(() => expect(view.result.current.list.isSuccess).toBe(true));
  return view;
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('storyKeys', () => {
  it('centralises the query keys of the stories feature', () => {
    expect(storyKeys.list(STORY_EVENT_ID)).toEqual(['stories', 'list', STORY_EVENT_ID]);
  });
});

describe('useEventStories (TG-68 criterion 10)', () => {
  it('gives the stories of the event', async () => {
    mockFetch(() => jsonResponse({ stories: [makeStory(1)] }));

    const { result } = await renderHook(() => useEventStories(STORY_EVENT_ID), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual([makeStory(1)]));
  });

  it('retries once a transient failure', async () => {
    const methods = mockFetch(() => problemResponse(503, 'SESSION_UNAVAILABLE'));

    const { result } = await renderHook(() => useEventStories(STORY_EVENT_ID), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.code).toBe('SESSION_UNAVAILABLE');
    expect(methods).toHaveLength(2);
  });

  it('does not retry a final failure', async () => {
    const methods = mockFetch(() => problemResponse(404, 'EVENT_NOT_FOUND'));

    const { result } = await renderHook(() => useEventStories(STORY_EVENT_ID), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(methods).toHaveLength(1);
  });
});

describe('useFeedStories (TG-948)', () => {
  it('retries one transient story-list failure at most once', async () => {
    let attempts = 0;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const path = new URL(request.url).pathname;
      if (path === '/api/events/active') return jsonResponse([{ id: STORY_EVENT_ID }]);
      attempts += 1;
      return problemResponse(503, 'SESSION_UNAVAILABLE');
    });

    renderHook(() => useFeedStories(), { wrapper });

    await waitFor(() =>
      expect(client.getQueryState(storyKeys.list(STORY_EVENT_ID))?.status).toBe('error'),
    );
    expect(attempts).toBe(2);
  });

  it('does not retry a non-transient story-list failure', async () => {
    let attempts = 0;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const path = new URL(request.url).pathname;
      if (path === '/api/events/active') return jsonResponse([{ id: STORY_EVENT_ID }]);
      attempts += 1;
      return problemResponse(404, 'EVENT_NOT_FOUND');
    });

    renderHook(() => useFeedStories(), { wrapper });

    await waitFor(() =>
      expect(client.getQueryState(storyKeys.list(STORY_EVENT_ID))?.status).toBe('error'),
    );
    expect(attempts).toBe(1);
  });

  it('limits concurrent story requests while retaining stories from every active event', async () => {
    const eventIds = Array.from(
      { length: 6 },
      (_, index) => `01a1bd9a-0000-7000-8000-${String(index + 11).padStart(12, '0')}`,
    );
    const pending: Array<() => void> = [];
    let activeRequests = 0;
    let peakRequests = 0;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const path = new URL(request.url).pathname;
      if (path === '/api/events/active') return jsonResponse(eventIds.map((id) => ({ id })));
      if (path.endsWith('/stories')) {
        activeRequests += 1;
        peakRequests = Math.max(peakRequests, activeRequests);
        return new Promise<Response>((resolve) => {
          pending.push(() => {
            activeRequests -= 1;
            resolve(jsonResponse({ stories: [] }));
          });
        });
      }
      throw new Error(`Unexpected request: ${path}`);
    });

    renderHook(() => useFeedStories(), { wrapper });

    try {
      await waitFor(() => expect(pending).toHaveLength(4));
      expect(peakRequests).toBe(4);
      expect(activeRequests).toBe(4);
      await act(async () => pending.splice(0).forEach((release) => release()));
      await waitFor(() => expect(pending).toHaveLength(2));
      await act(async () => pending.splice(0).forEach((release) => release()));
      await waitFor(() => expect(activeRequests).toBe(0));
      expect(peakRequests).toBe(4);
    } finally {
      await act(async () => pending.splice(0).forEach((release) => release()));
    }
  });

  it('loads stories for every active event, retries transient failures and filters expired items', async () => {
    const secondEventId = '01a1bd9a-0000-7000-8000-0000000000e2';
    const firstStory = makeStory(1, { expires_at: new Date(Date.now() + 60_000).toISOString() });
    const calls: string[] = [];
    let firstEventAttempts = 0;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const path = new URL(request.url).pathname;
      calls.push(path);
      if (path === '/api/events/active') {
        return jsonResponse([{ id: STORY_EVENT_ID }, { id: secondEventId }]);
      }
      if (path === `/api/events/${STORY_EVENT_ID}/stories`) {
        firstEventAttempts += 1;
        return firstEventAttempts === 1
          ? problemResponse(503, 'SESSION_UNAVAILABLE')
          : jsonResponse({ stories: [firstStory] });
      }
      if (path === `/api/events/${secondEventId}/stories`) {
        return jsonResponse({ stories: [makeStory(2)] });
      }
      throw new Error(`Unexpected request: ${path}`);
    });

    const { result } = await renderHook(() => useFeedStories(), { wrapper });

    await waitFor(() =>
      expect(result.current).toEqual([{ eventId: STORY_EVENT_ID, story: firstStory }]),
    );
    expect(firstEventAttempts).toBe(2);
    expect(calls).toContain(`/api/events/${secondEventId}/stories`);
    expect(result.current.map(({ story }) => story.id)).not.toContain(makeStory(2).id);
  });

  it('does not request stories when there are no active events', async () => {
    const calls = mockFetch(() => jsonResponse([]));

    const { result } = await renderHook(() => useFeedStories(), { wrapper });

    await waitFor(() => expect(result.current).toEqual([]));
    expect(calls).toEqual(['GET']);
  });
});

describe('useCreateStory (TG-68 criterion 10)', () => {
  it('uploads the photo and asks for the list again', async () => {
    const methods = mockFetch((method) =>
      method === 'POST' ? jsonResponse(makeStory(1), 201) : jsonResponse({ stories: [] }),
    );
    const { result } = await renderWithList(() => useCreateStory(STORY_EVENT_ID));

    await act(() => result.current.mutation.mutateAsync(PHOTO));

    await waitFor(() => expect(methods).toEqual(['GET', 'POST', 'GET']));
  });
});

describe('useDeleteStory (TG-68 criterion 5)', () => {
  it('deletes the story and asks for the list again', async () => {
    const methods = mockFetch((method) =>
      method === 'DELETE'
        ? new Response(null, { status: 204 })
        : jsonResponse({ stories: [makeStory(1)] }),
    );
    const { result } = await renderWithList(() => useDeleteStory(STORY_EVENT_ID));

    await act(() => result.current.mutation.mutateAsync(makeStory(1).id));

    await waitFor(() => expect(methods).toEqual(['GET', 'DELETE', 'GET']));
  });

  it('also asks for the list again when the story had already expired', async () => {
    const methods = mockFetch((method) =>
      method === 'DELETE'
        ? problemResponse(404, 'STORY_NOT_FOUND')
        : jsonResponse({ stories: [makeStory(1)] }),
    );
    const { result } = await renderWithList(() => useDeleteStory(STORY_EVENT_ID));

    await act(async () => {
      await expect(result.current.mutation.mutateAsync(makeStory(1).id)).rejects.toMatchObject({
        code: 'STORY_NOT_FOUND',
      });
    });

    await waitFor(() => expect(methods).toEqual(['GET', 'DELETE', 'GET']));
  });
});
