import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react-native';

import { jsonResponse } from '../../../../__mocks__/apod';
import { EVENT_ID, makePost } from '../../../../__mocks__/posts';
import type { ServerFrame } from '../../../shared/realtime';
import { saveTokens } from '../../auth/tokenStorage';
import { EventPosts } from './EventPosts';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});
// The private channel of the shared connection: the test sends the frames itself.
const mockSocket = {
  listeners: new Set<(frame: ServerFrame) => void>(),
  /** Renders that asked for the connection: none while no post of hers waits (TG-81). */
  uses: 0,
  // Stable, like the real one: the hooks re-subscribe whenever its identity changes.
  subscribePrivate: (listener: (frame: ServerFrame) => void) => {
    mockSocket.listeners.add(listener);
    return () => mockSocket.listeners.delete(listener);
  },
};
jest.mock('../../../shared/realtime', () => ({
  useSocket: () => {
    mockSocket.uses += 1;
    return {
      status: 'open',
      error: null,
      reconnect: jest.fn(),
      send: jest.fn(),
      sendEphemeral: jest.fn(),
      subscribe: jest.fn(() => () => undefined),
      subscribePrivate: mockSocket.subscribePrivate,
    };
  },
}));

/** Same id as the author of `makePost`: those posts are the ones of the session. */
const ME = {
  id: '01a1bd9a-0000-7000-8000-0000000000aa',
  email: 'ana@example.com',
  display_name: 'Ana',
  avatar_url: null,
  preferred_language: 'ca',
  role: 'user',
};
const POSTS_PATH = `/api/events/${EVENT_ID}/posts`;
const PENDING = "S'està avaluant";
/** A bound on the reads of the posts, so a loop of refetches fails the test instead of hanging. */
const MAX_READS = 5;

let client: QueryClient;

/** Someone else: her posts never open the connection. */
const PAU = { id: '01a1bd9a-0000-7000-8000-0000000000bb', name: 'Pau' };

/**
 * `/api/users/me` answers with ME; the posts, with the status of the current read and the given
 * fields.
 */
function mockApi(
  statusOfRead: (read: number) => 'pending' | 'in_review' | 'approved' | 'rejected',
  fields: Record<string, unknown> = {},
) {
  let reads = 0;
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const { pathname } = new URL(request.url);
    if (pathname === '/api/users/me') return jsonResponse(ME);
    if (pathname !== POSTS_PATH || reads >= MAX_READS) throw new Error(`unexpected ${pathname}`);
    reads += 1;
    return jsonResponse({
      items: [makePost(1, { moderation_status: statusOfRead(reads), ...fields })],
      next_cursor: null,
    });
  });
  return () => reads;
}
const emit = (frame: ServerFrame) => mockSocket.listeners.forEach((listener) => listener(frame));
/**
 * The first read, then the one of starting to listen with the socket open: the pub/sub keeps
 * nothing, so a verdict sent before is only seen by reading again (TG-81, review of #274).
 */
const READS_ONCE_LISTENING = 2;

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockSocket.listeners.clear();
  mockSocket.uses = 0;
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});
afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

async function renderPosts() {
  return render(
    <QueryClientProvider client={client}>
      <EventPosts eventId={EVENT_ID} />
    </QueryClientProvider>,
  );
}
const verdictOnPost = (contentType = 'post'): ServerFrame => ({
  type: 'moderation.status',
  payload: { content_type: contentType, content_id: makePost(1).id, moderation_status: 'approved' },
});

describe('tg81 EventPosts: the verdict on a post of the author arrives live (TG-81)', () => {
  it('tg81 event posts: a moderation.status of a post reads the posts of the event again', async () => {
    const reads = mockApi(() => 'pending');
    await renderPosts();
    expect(await screen.findByText('Publicació 1')).toBeTruthy();
    await waitFor(() => expect(reads()).toBe(READS_ONCE_LISTENING));

    await act(async () => emit(verdictOnPost()));

    await waitFor(() => expect(reads()).toBe(READS_ONCE_LISTENING + 1));
  });

  it('tg81 event posts: a moderation.status of a chat message does not read the posts again', async () => {
    const reads = mockApi(() => 'pending');
    await renderPosts();
    expect(await screen.findByText('Publicació 1')).toBeTruthy();
    expect(mockSocket.listeners.size).toBe(1);
    await waitFor(() => expect(reads()).toBe(READS_ONCE_LISTENING));

    await act(async () => emit(verdictOnPost('chat_message')));

    expect(reads()).toBe(READS_ONCE_LISTENING);
  });

  it('tg81 event posts: the status of her post goes away once the verdict approves it', async () => {
    const reads = mockApi((read) => (read <= READS_ONCE_LISTENING ? 'pending' : 'approved'));
    await renderPosts();
    expect(await screen.findByText(PENDING, { includeHiddenElements: true })).toBeTruthy();
    await waitFor(() => expect(reads()).toBe(READS_ONCE_LISTENING));

    await act(async () => emit(verdictOnPost()));

    await waitFor(() =>
      expect(screen.queryByText(PENDING, { includeHiddenElements: true })).toBeNull(),
    );
    expect(screen.getByText('Publicació 1')).toBeTruthy();
  });

  it('tg81 event posts: a verdict sent before it listened is not lost', async () => {
    // Approved by the second read: the frame went out before the listener was there.
    const reads = mockApi((read) => (read === 1 ? 'pending' : 'approved'));
    await renderPosts();

    await waitFor(() => expect(reads()).toBe(READS_ONCE_LISTENING));
    await waitFor(() =>
      expect(screen.queryByText(PENDING, { includeHiddenElements: true })).toBeNull(),
    );
    expect(screen.getByText('Publicació 1')).toBeTruthy();
  });
});

describe('tg81 EventPosts: the connection only while a post of hers waits (TG-81)', () => {
  /** Her own posts show Delete once the session owner is known (Edit is hidden when rejected). */
  const ownerKnown = () => screen.findByRole('button', { name: 'Esborra' });

  it('tg81 event posts: with her posts approved the connection is not opened', async () => {
    mockApi(() => 'approved');
    await renderPosts();
    expect(await ownerKnown()).toBeTruthy();

    expect(mockSocket.uses).toBe(0);
    expect(mockSocket.listeners.size).toBe(0);
  });

  it.each(['pending', 'in_review'] as const)(
    'tg81 event posts: a post %s of someone else does not open the connection',
    async (status) => {
      mockApi(() => status, { author: PAU });
      await renderPosts();
      expect(await screen.findByRole('button', { name: 'Més accions' })).toBeTruthy();

      expect(mockSocket.uses).toBe(0);
      expect(mockSocket.listeners.size).toBe(0);
    },
  );

  it.each(['pending', 'in_review'] as const)(
    'tg81 event posts: a post %s of hers opens the connection and listens to it',
    async (status) => {
      mockApi(() => status);
      await renderPosts();
      expect(await ownerKnown()).toBeTruthy();

      expect(mockSocket.uses).toBeGreaterThan(0);
      expect(mockSocket.listeners.size).toBe(1);
    },
  );

  it('tg81 event posts: her approved post with an edit waiting listens and reads the posts again', async () => {
    const reads = mockApi(() => 'approved', {
      pending_revision: { text: 'Text nou', status: 'pending' },
    });
    await renderPosts();
    expect(await ownerKnown()).toBeTruthy();
    expect(mockSocket.listeners.size).toBe(1);
    await waitFor(() => expect(reads()).toBe(READS_ONCE_LISTENING));

    await act(async () => emit(verdictOnPost()));

    await waitFor(() => expect(reads()).toBe(READS_ONCE_LISTENING + 1));
  });

  it('tg81 event posts: once her post is approved the connection is let go', async () => {
    const reads = mockApi((read) => (read <= READS_ONCE_LISTENING ? 'pending' : 'approved'));
    await renderPosts();
    expect(await ownerKnown()).toBeTruthy();
    await waitFor(() => expect(reads()).toBe(READS_ONCE_LISTENING));
    expect(mockSocket.listeners.size).toBe(1);

    await act(async () => emit(verdictOnPost()));

    await waitFor(() => expect(mockSocket.listeners.size).toBe(0));
  });

  it('tg812 event posts: a rejected post of hers does not open the connection', async () => {
    mockApi(() => 'rejected');
    await renderPosts();
    expect(await ownerKnown()).toBeTruthy();

    expect(mockSocket.uses).toBe(0);
    expect(mockSocket.listeners.size).toBe(0);
  });

  it('tg812 event posts: an approved post with a rejected revision does not open the connection', async () => {
    mockApi(() => 'approved', {
      pending_revision: { text: 'Text nou', status: 'rejected' },
    });
    await renderPosts();
    expect(await ownerKnown()).toBeTruthy();

    expect(mockSocket.uses).toBe(0);
    expect(mockSocket.listeners.size).toBe(0);
  });

  it('tg812 event posts: an approved post with pending_revision undefined does not open the connection', async () => {
    mockApi(() => 'approved', { pending_revision: undefined });
    await renderPosts();
    expect(await ownerKnown()).toBeTruthy();

    expect(mockSocket.uses).toBe(0);
    expect(mockSocket.listeners.size).toBe(0);
  });

  it('tg812 event posts: once her post is rejected the connection is let go', async () => {
    const reads = mockApi((read) => (read <= READS_ONCE_LISTENING ? 'in_review' : 'rejected'));
    await renderPosts();
    expect(await ownerKnown()).toBeTruthy();
    await waitFor(() => expect(reads()).toBe(READS_ONCE_LISTENING));
    expect(mockSocket.listeners.size).toBe(1);

    await act(async () =>
      emit({
        type: 'moderation.status',
        payload: {
          content_type: 'post',
          content_id: makePost(1).id,
          moderation_status: 'rejected',
        },
      }),
    );

    await waitFor(() => expect(mockSocket.listeners.size).toBe(0));
  });
});
