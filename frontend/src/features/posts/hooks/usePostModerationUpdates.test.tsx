import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import type { ServerFrame } from '../../../shared/realtime';
import { usePostModerationUpdates } from './usePostModerationUpdates';
import { postKeys } from './usePosts';

const mockSocket = {
  listeners: new Set<(frame: ServerFrame) => void>(),
  // Stable, like the real one: the hooks re-subscribe whenever its identity changes.
  subscribePrivate: (listener: (frame: ServerFrame) => void) => {
    mockSocket.listeners.add(listener);
    return () => mockSocket.listeners.delete(listener);
  },
};
jest.mock('../../../shared/realtime', () => ({
  useSocket: () => ({
    status: 'open',
    error: null,
    reconnect: jest.fn(),
    send: jest.fn(),
    sendEphemeral: jest.fn(),
    subscribePrivate: mockSocket.subscribePrivate,
  }),
}));
jest.mock('../../auth/socketAuth', () => ({ socketAuth: {} }));

const EVENT_ID = '01a1bd9a-0000-7000-8000-000000000001';
const OTHER_EVENT_ID = '01a1bd9a-0000-7000-8000-000000000002';
const POST_ID = '01a1bd9a-0000-7000-8000-0000000000f1';

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
const emit = (frame: ServerFrame) => mockSocket.listeners.forEach((listener) => listener(frame));
const invalidated = (eventId: string) =>
  client.getQueryState(postKeys.list(eventId))?.isInvalidated;
const moderation = (contentType: string) => ({
  type: 'moderation.status',
  payload: { content_type: contentType, content_id: POST_ID, moderation_status: 'approved' },
});

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  client.setQueryData(postKeys.list(EVENT_ID), { pages: [], pageParams: [] });
  client.setQueryData(postKeys.list(OTHER_EVENT_ID), { pages: [], pageParams: [] });
  mockSocket.listeners.clear();
});
afterEach(() => client.clear());

describe('tg81 usePostModerationUpdates (TG-81): the author sees the verdict of her post', () => {
  it('tg81 moderation status: a moderation.status of a post reads the posts of the event again', async () => {
    await renderHook(() => usePostModerationUpdates(EVENT_ID), { wrapper });

    await act(async () => emit(moderation('post')));

    expect(invalidated(EVENT_ID)).toBe(true);
    expect(invalidated(OTHER_EVENT_ID)).toBe(false);
  });

  it.each(['chat_message', 'direct_message'])(
    'tg81 moderation status: a moderation.status of a %s leaves the posts as they were',
    async (contentType) => {
      await renderHook(() => usePostModerationUpdates(EVENT_ID), { wrapper });

      await act(async () => emit(moderation(contentType)));

      expect(invalidated(EVENT_ID)).toBe(false);
    },
  );

  it('tg81 moderation status: another frame with a post payload leaves the posts as they were', async () => {
    await renderHook(() => usePostModerationUpdates(EVENT_ID), { wrapper });

    await act(async () => emit({ ...moderation('post'), type: 'dm.message' }));

    expect(invalidated(EVENT_ID)).toBe(false);
  });

  it('tg81 moderation status: stops listening on unmount', async () => {
    const { unmount } = await renderHook(() => usePostModerationUpdates(EVENT_ID), { wrapper });
    expect(mockSocket.listeners.size).toBe(1);

    await unmount();

    expect(mockSocket.listeners.size).toBe(0);
  });
});
