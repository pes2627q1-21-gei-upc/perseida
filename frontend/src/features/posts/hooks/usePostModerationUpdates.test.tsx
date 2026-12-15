import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import type { ServerFrame } from '../../../shared/realtime';
import { feedKeys } from './useFeed';
import { useFeedModerationUpdates, usePostModerationUpdates } from './usePostModerationUpdates';
import { postKeys } from './usePosts';

let mockStatus = 'open';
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
    status: mockStatus,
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
const feedInvalidated = () => client.getQueryState(feedKeys.feed())?.isInvalidated;
const moderation = (contentType: string) => ({
  type: 'moderation.status',
  payload: { content_type: contentType, content_id: POST_ID, moderation_status: 'approved' },
});

// setQueryData leaves the posts read, as if a request had just answered.
const readNow = (eventId: string) =>
  client.setQueryData(postKeys.list(eventId), { pages: [], pageParams: [] });
const readFeedNow = () => client.setQueryData(feedKeys.feed(), { pages: [], pageParams: [] });

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  readNow(EVENT_ID);
  readNow(OTHER_EVENT_ID);
  readFeedNow();
  mockSocket.listeners.clear();
  mockStatus = 'open';
});
afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('tg81 usePostModerationUpdates (TG-81): the author sees the verdict of her post', () => {
  it('tg81 moderation status: a moderation.status of a post reads the posts of the event again', async () => {
    await renderHook(() => usePostModerationUpdates(EVENT_ID), { wrapper });
    readNow(EVENT_ID);

    await act(async () => emit(moderation('post')));

    expect(invalidated(EVENT_ID)).toBe(true);
    expect(invalidated(OTHER_EVENT_ID)).toBe(false);
  });

  it.each(['chat_message', 'direct_message'])(
    'tg81 moderation status: a moderation.status of a %s leaves the posts as they were',
    async (contentType) => {
      await renderHook(() => usePostModerationUpdates(EVENT_ID), { wrapper });
      readNow(EVENT_ID);

      await act(async () => emit(moderation(contentType)));

      expect(invalidated(EVENT_ID)).toBe(false);
    },
  );

  it('tg81 moderation status: another frame with a post payload leaves the posts as they were', async () => {
    await renderHook(() => usePostModerationUpdates(EVENT_ID), { wrapper });
    readNow(EVENT_ID);

    await act(async () => emit({ ...moderation('post'), type: 'dm.message' }));

    expect(invalidated(EVENT_ID)).toBe(false);
  });

  it('tg81 moderation status: stops listening on unmount', async () => {
    const { unmount } = await renderHook(() => usePostModerationUpdates(EVENT_ID), { wrapper });
    expect(mockSocket.listeners.size).toBe(1);

    await unmount();

    expect(mockSocket.listeners.size).toBe(0);
  });

  // The pub/sub keeps nothing: a verdict sent before the listener was there, or while the socket
  // was closed, is only seen by reading the posts again (TG-81, review of #274).
  it('tg81 moderation status: starting to listen with the socket open reads the posts again', async () => {
    await renderHook(() => usePostModerationUpdates(EVENT_ID), { wrapper });

    expect(invalidated(EVENT_ID)).toBe(true);
    expect(invalidated(OTHER_EVENT_ID)).toBe(false);
  });

  it('tg81 moderation status: the socket opening after the first read reads the posts again', async () => {
    mockStatus = 'connecting';
    const { rerender } = await renderHook(() => usePostModerationUpdates(EVENT_ID), { wrapper });
    expect(invalidated(EVENT_ID)).toBe(false);

    mockStatus = 'open';
    await rerender({});

    expect(invalidated(EVENT_ID)).toBe(true);
  });

  it('tg81 moderation status: reconnecting reads the posts again once', async () => {
    const { rerender } = await renderHook(() => usePostModerationUpdates(EVENT_ID), { wrapper });
    readNow(EVENT_ID);
    mockStatus = 'reconnecting';
    await rerender({});
    expect(invalidated(EVENT_ID)).toBe(false);

    mockStatus = 'open';
    await rerender({});
    expect(invalidated(EVENT_ID)).toBe(true);

    readNow(EVENT_ID);
    await rerender({});
    expect(invalidated(EVENT_ID)).toBe(false);
  });
});

describe('useFeedModerationUpdates (TG-860): the author sees post verdicts in the general feed', () => {
  it('invalidates feedKeys.feed() when a moderation.status frame for a post arrives', async () => {
    await renderHook(() => useFeedModerationUpdates(), { wrapper });
    readFeedNow();

    await act(async () => emit(moderation('post')));

    expect(feedInvalidated()).toBe(true);
    expect(invalidated(EVENT_ID)).toBe(false);
  });

  it.each(['chat_message', 'direct_message'])(
    'ignores moderation.status frames for %s',
    async (contentType) => {
      await renderHook(() => useFeedModerationUpdates(), { wrapper });
      readFeedNow();

      await act(async () => emit(moderation(contentType)));

      expect(feedInvalidated()).toBe(false);
    },
  );

  it('ignores non-moderation frames even with a post payload', async () => {
    await renderHook(() => useFeedModerationUpdates(), { wrapper });
    readFeedNow();

    await act(async () => emit({ ...moderation('post'), type: 'dm.message' }));

    expect(feedInvalidated()).toBe(false);
  });

  it('stops listening on unmount', async () => {
    const { unmount } = await renderHook(() => useFeedModerationUpdates(), { wrapper });
    expect(mockSocket.listeners.size).toBe(1);

    await unmount();

    expect(mockSocket.listeners.size).toBe(0);
  });

  it('invalidates feedKeys.feed() when starting with the socket already open', async () => {
    await renderHook(() => useFeedModerationUpdates(), { wrapper });

    expect(feedInvalidated()).toBe(true);
    expect(invalidated(EVENT_ID)).toBe(false);
  });

  it('invalidates feedKeys.feed() when the socket transitions to open', async () => {
    mockStatus = 'connecting';
    const { rerender } = await renderHook(() => useFeedModerationUpdates(), { wrapper });
    expect(feedInvalidated()).toBe(false);

    mockStatus = 'open';
    await rerender({});

    expect(feedInvalidated()).toBe(true);
  });

  it('invalidates feedKeys.feed() once when reconnecting to open', async () => {
    const { rerender } = await renderHook(() => useFeedModerationUpdates(), { wrapper });
    readFeedNow();
    mockStatus = 'reconnecting';
    await rerender({});
    expect(feedInvalidated()).toBe(false);

    mockStatus = 'open';
    await rerender({});
    expect(feedInvalidated()).toBe(true);

    readFeedNow();
    await rerender({});
    expect(feedInvalidated()).toBe(false);
  });
});
