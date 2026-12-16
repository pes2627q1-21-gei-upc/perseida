import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { BottomTabBarHeightContext } from 'expo-router/tabs';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { apodImage, jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { commentPage, EVENT_ID, makePost } from '../../../../__mocks__/posts';
import { mockUserProfile } from '../../../../__mocks__/profile';
import { makeStory, STORY_EVENT_ID } from '../../../../__mocks__/stories';
import { colors } from '../../../shared/theme';
import type { ServerFrame } from '../../../shared/realtime';
import { saveTokens } from '../../auth/tokenStorage';
import { HomeFeedScreen } from './HomeFeedScreen';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('../../events/hooks/useEvents', () => ({
  ...jest.requireActual('../../events/hooks/useEvents'),
  useMapEvents: () => ({ data: { active: [], upcoming: [], all: [] }, isLoading: false }),
}));

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

let mockSocketStatus = 'connecting';
const mockSocket = {
  listeners: new Set<(frame: ServerFrame) => void>(),
  subscribePrivate: (listener: (frame: ServerFrame) => void) => {
    mockSocket.listeners.add(listener);
    return () => mockSocket.listeners.delete(listener);
  },
};
jest.mock('../../../shared/realtime', () => ({
  useSocket: () => ({
    status: mockSocketStatus,
    error: null,
    reconnect: jest.fn(),
    send: jest.fn(),
    sendEphemeral: jest.fn(),
    subscribe: jest.fn(() => () => undefined),
    subscribePrivate: mockSocket.subscribePrivate,
  }),
}));
jest.mock('../../auth/socketAuth', () => ({ socketAuth: {} }));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const POST_1 = makePost(1, {
  text: 'Primera publicació del feed',
  event: { id: EVENT_ID, title: 'Perseids 2026' },
  likes_count: 2,
  liked_by_me: false,
  comments_count: 1,
});
const POST_2 = makePost(2, { text: 'Segona publicació del feed' });

let client: QueryClient;

interface Call {
  method: string;
  url: URL;
}

function mockApi(
  overrides: Partial<{
    apod: () => Response | Promise<Response>;
    posts: (url: URL) => Response | Promise<Response>;
    activeEvents: () => Response | Promise<Response>;
    stories: () => Response | Promise<Response>;
    user: () => Response | Promise<Response>;
    like: () => Response | Promise<Response>;
  }> = {},
) {
  const calls: Call[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    calls.push({ method: request.method, url });

    if (url.pathname === '/api/apod') {
      return overrides.apod ? overrides.apod() : jsonResponse(apodImage);
    }
    if (url.pathname === '/api/events/active') {
      return overrides.activeEvents ? overrides.activeEvents() : jsonResponse([]);
    }
    if (url.pathname.endsWith('/stories')) {
      return overrides.stories ? overrides.stories() : jsonResponse({ stories: [] });
    }
    if (url.pathname === '/api/users/me') {
      return overrides.user ? overrides.user() : jsonResponse(mockUserProfile);
    }
    if (url.pathname === '/api/posts' && request.method === 'GET') {
      return overrides.posts
        ? overrides.posts(url)
        : jsonResponse({ items: [POST_1], next_cursor: null });
    }
    if (url.pathname.endsWith('/like')) {
      return overrides.like
        ? overrides.like()
        : jsonResponse({ likes_count: 3, liked_by_me: true });
    }
    if (url.pathname.endsWith('/comments')) {
      return jsonResponse(commentPage([]));
    }
    return jsonResponse(POST_1, 201);
  });
  return calls;
}

async function renderHome() {
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <BottomTabBarHeightContext.Provider value={64}>
        <QueryClientProvider client={client}>
          <HomeFeedScreen />
        </QueryClientProvider>
      </BottomTabBarHeightContext.Provider>
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  mockPush.mockReset();
  mockSocket.listeners.clear();
  mockSocketStatus = 'connecting';
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('HomeFeedScreen (TG-860)', () => {
  it('replaces temporary home buttons with the feed, APOD card and compose button', async () => {
    mockApi();
    await renderHome();

    expect(screen.getByTestId('home-screen')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Perseida' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Nova publicació' })).toBeOnTheScreen();

    // Temporary home shortcuts are gone from the home screen.
    expect(screen.queryByRole('button', { name: "Mapa d'esdeveniments" })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pregunta del dia' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Les meves sortides' })).toBeNull();
    expect(screen.queryByRole('button', { name: /tanca la sessió/i })).toBeNull();

    // APOD card is shown at the top and navigates to /apod when pressed.
    expect(await screen.findByText(apodImage.title)).toBeOnTheScreen();
    await fireEvent.press(screen.getByText(apodImage.title));
    expect(mockPush).toHaveBeenCalledWith('/apod');
  });

  it('shows active stories above feed posts and returns to the feed after closing one (TG-948 criteria 1 and 3)', async () => {
    const story = makeStory(1, { expires_at: new Date(Date.now() + 60_000).toISOString() });
    mockApi({
      activeEvents: () => jsonResponse([{ id: STORY_EVENT_ID }]),
      stories: () => jsonResponse({ stories: [story] }),
    });

    await renderHome();

    const storyButton = await screen.findByRole('button', {
      name: 'Foto de Laia de l’esdeveniment, sense veure',
    });
    const scroll = screen.getByTestId('feed-stories-scroll');
    const tray = screen.getByRole('header', { name: 'Fotos de les últimes 24 h' });
    const ring = screen.getByTestId(`story-ring-${makeStory(1).id}`, {
      includeHiddenElements: true,
    });
    const image = screen.getByTestId(`story-image-${makeStory(1).id}`, {
      includeHiddenElements: true,
    });
    expect(tray).toBeOnTheScreen();
    expect(storyButton.props.accessibilityLabel).toBe(
      'Foto de Laia de l’esdeveniment, sense veure',
    );
    expect(StyleSheet.flatten(scroll.parent!.props.style)).toMatchObject({ width: '100%' });
    expect(scroll.props.horizontal).toBe(true);
    expect(scroll.props.showsHorizontalScrollIndicator).toBe(false);
    expect(scroll.props.contentContainerStyle.gap).toBeGreaterThan(0);
    expect(scroll.props.contentContainerStyle.padding).toBeGreaterThan(0);
    expect(StyleSheet.flatten(tray.props.style).color).toBe(colors.dia.text.primary);
    expect(StyleSheet.flatten(ring.props.style).borderColor).toBe(colors.dia.brand);
    expect(image.props.source).toEqual({ uri: 'http://api.test/media/stories/photo-1.jpg' });
    expect(image.props.style).toMatchObject({ width: 64, height: 64 });
    expect(screen.getByText('Laia')).toBeOnTheScreen();
    expect(await screen.findByText('Primera publicació del feed')).toBeOnTheScreen();
    await fireEvent.press(storyButton);
    expect(screen.getByTestId('story-viewer')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Tanca la foto' }));
    expect(screen.queryByTestId('story-viewer')).toBeNull();
    expect(screen.getByText('Primera publicació del feed')).toBeOnTheScreen();
  });

  it('labels review stories and marks an owned story as seen when opened', async () => {
    const story = makeStory(2, {
      author: { ...makeStory(2).author, id: mockUserProfile.id },
      status: 'pending',
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    });
    mockApi({
      activeEvents: () => jsonResponse([{ id: STORY_EVENT_ID }]),
      stories: () => jsonResponse({ stories: [story] }),
    });

    await renderHome();

    const storyButton = await screen.findByRole('button', {
      name: 'Foto de Laia de l’esdeveniment, en revisió, sense veure',
    });
    expect(screen.getByText('En revisió')).toBeOnTheScreen();
    await fireEvent.press(storyButton);

    expect(screen.getByText('S’està revisant: només la veus tu.')).toBeOnTheScreen();
    expect(await screen.findByRole('button', { name: 'Esborra' })).toBeOnTheScreen();
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Foto de Laia de l’esdeveniment, en revisió' }),
      ).toBeOnTheScreen(),
    );
    expect(
      StyleSheet.flatten(
        screen.getByTestId(`story-ring-${story.id}`, { includeHiddenElements: true }).props.style,
      ).borderColor,
    ).toBe('transparent');
  });

  it('keeps the story viewer usable while the current user is still loading', async () => {
    let resolveUser!: (response: Response) => void;
    const pendingUser = new Promise<Response>((resolve) => {
      resolveUser = resolve;
    });
    const story = makeStory(3, { expires_at: new Date(Date.now() + 60_000).toISOString() });
    mockApi({
      user: () => pendingUser,
      activeEvents: () => jsonResponse([{ id: STORY_EVENT_ID }]),
      stories: () => jsonResponse({ stories: [story] }),
    });

    await renderHome();
    await fireEvent.press(await screen.findByRole('button', { name: /Foto de Laia/ }));

    expect(screen.getByTestId('story-viewer')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Esborra' })).toBeNull();
    resolveUser(jsonResponse(mockUserProfile));
    expect(await screen.findByText('The Orion Nebula')).toBeOnTheScreen();
  });

  it('does not render a stories tray when there are no active stories (TG-948 criterion 4)', async () => {
    mockApi();
    await renderHome();

    expect(await screen.findByText('Primera publicació del feed')).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'Fotos de les últimes 24 h' })).toBeNull();
  });

  it('TG-869 asks for the APOD card in the language of the app', async () => {
    const calls = mockApi();

    await renderHome();

    expect(await screen.findByText(apodImage.title)).toBeOnTheScreen();
    const apod = calls.find(({ url }) => url.pathname === '/api/apod');
    expect(apod?.url.searchParams.get('lang')).toBe('ca');
  });

  it('lets a tap on a post button work while the keyboard of its edit form is open', async () => {
    await renderHome();

    const list = await screen.findByLabelText('Publicacions de la comunitat');
    expect(list.props.keyboardShouldPersistTaps).toBe('handled');
  });

  it('gives the feed list the full device width like Outings and Pending (TG-936)', async () => {
    mockApi();
    await renderHome();

    const list = await screen.findByLabelText('Publicacions de la comunitat');
    expect(StyleSheet.flatten(list.props.style)).toMatchObject({ width: '100%' });
  });

  it('keeps showing feed posts when the APOD request fails', async () => {
    mockApi({ apod: () => problemResponse(503, 'APOD_UNAVAILABLE') });
    await renderHome();

    expect(await screen.findByText('Primera publicació del feed')).toBeOnTheScreen();
    expect(screen.queryByText(apodImage.title)).toBeNull();
  });

  it('navigates to the linked event, toggles like, and opens comments and compose modals', async () => {
    const calls = mockApi();
    await renderHome();

    expect(await screen.findByText('Primera publicació del feed')).toBeOnTheScreen();

    // Open event from tag.
    await fireEvent.press(screen.getByRole('button', { name: /Perseids 2026/ }));
    expect(mockPush).toHaveBeenCalledWith(`/events/${EVENT_ID}`);

    // Like post.
    await fireEvent.press(screen.getByRole('button', { name: /Fes m'agrada/ }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === 'POST' && c.url.pathname === `/api/posts/${POST_1.id}/like`),
      ).toBe(true),
    );

    // Open comments modal.
    await fireEvent.press(screen.getByRole('button', { name: /Comentaris/ }));
    expect(await screen.findByText('Comentaris')).toBeOnTheScreen();
    // TG-940: the comments sheet has no close button; its accessible escape action closes it.
    await act(async () => {
      (
        screen.getByTestId('feed-sheet-header').props.onAccessibilityAction as (
          event: unknown,
        ) => void
      )({
        nativeEvent: { actionName: 'escape' },
      });
    });

    // Open new post modal.
    await fireEvent.press(screen.getByRole('button', { name: 'Nova publicació' }));
    expect(await screen.findByLabelText('La teva publicació')).toBeOnTheScreen();
  });

  it('loads the next page on scroll end and keeps loaded items on footer retry (TG-644)', async () => {
    let page2Attempts = 0;
    mockApi({
      posts: (url) => {
        if (url.searchParams.get('cursor') === 'c1') {
          page2Attempts += 1;
          if (page2Attempts <= 2) return problemResponse(503, 'INTERNAL_ERROR');
          return jsonResponse({ items: [POST_2], next_cursor: null });
        }
        return jsonResponse({ items: [POST_1], next_cursor: 'c1' });
      },
    });
    await renderHome();

    expect(await screen.findByText('Primera publicació del feed')).toBeOnTheScreen();

    const list = screen.getByLabelText('Publicacions de la comunitat');
    await fireEvent(list, 'endReached');

    // First page remains visible while the footer offers a retry button.
    const retry = await screen.findByRole('button', { name: 'Torna-ho a provar' });
    expect(screen.getByText('Primera publicació del feed')).toBeOnTheScreen();

    await fireEvent.press(retry);
    expect(await screen.findByText('Segona publicació del feed')).toBeOnTheScreen();
  });

  it('shows the initial loading state while the feed is loading', async () => {
    mockApi({ posts: () => new Promise<Response>(() => {}) });
    await renderHome();

    expect(screen.getByText('Carregant les publicacions...')).toBeOnTheScreen();
  });

  it('shows the empty state when there are no posts', async () => {
    mockApi({ posts: () => jsonResponse({ items: [], next_cursor: null }) });
    await renderHome();

    expect(
      await screen.findByText('Encara no hi ha publicacions. Comparteix la primera!'),
    ).toBeOnTheScreen();
  });

  it('shows an error state with retry when the initial load fails and recovers on retry', async () => {
    let attempts = 0;
    mockApi({
      posts: () => {
        attempts += 1;
        if (attempts <= 2) return problemResponse(503, 'INTERNAL_ERROR');
        return jsonResponse({ items: [POST_1], next_cursor: null });
      },
    });
    await renderHome();

    const retry = await screen.findByRole('button', { name: 'Torna-ho a provar' });
    await fireEvent.press(retry);

    expect(await screen.findByText('Primera publicació del feed')).toBeOnTheScreen();
  });

  it('announces a translated error alert and rolls back when toggling a like fails', async () => {
    mockApi({ like: () => problemResponse(429, 'RATE_LIMITED') });
    await renderHome();

    expect(await screen.findByText('Primera publicació del feed')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: /Fes m'agrada/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Hi ha molta activitat ara mateix. Espera una mica i torna-ho a provar.',
    );
    const likeButton = screen.getByRole('button', { name: /Fes m'agrada/ });
    expect(likeButton.props['aria-pressed']).toBe(false);
    expect(likeButton).toHaveTextContent(/2/);
  });

  it('hides the footer retry button when a next-page error is not retryable', async () => {
    mockApi({
      posts: (url) =>
        url.searchParams.get('cursor') === 'c1'
          ? problemResponse(400, 'INVALID_CURSOR')
          : jsonResponse({ items: [POST_1], next_cursor: 'c1' }),
    });
    await renderHome();

    expect(await screen.findByText('Primera publicació del feed')).toBeOnTheScreen();
    await fireEvent(screen.getByLabelText('Publicacions de la comunitat'), 'endReached');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "No s'han pogut carregar més resultats. Torna-ho a provar.",
    );
    expect(screen.getByText('Primera publicació del feed')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
  });

  it('exposes testID="home-apod" on the APOD card to keep the Maestro E2E flow working', async () => {
    mockApi();
    await renderHome();

    const apodCard = await screen.findByTestId('home-apod');
    expect(apodCard).toBeOnTheScreen();
    await fireEvent.press(apodCard);
    expect(mockPush).toHaveBeenCalledWith('/apod');
  });

  it('configures pull-to-refresh with the translated feed.refresh label and refetches the feed', async () => {
    let reads = 0;
    const calls = mockApi({
      posts: () => {
        reads += 1;
        return jsonResponse({ items: [reads === 1 ? POST_1 : POST_2], next_cursor: null });
      },
    });
    await renderHome();

    expect(await screen.findByText('Primera publicació del feed')).toBeOnTheScreen();

    const list = screen.getByLabelText('Publicacions de la comunitat');
    const { refreshControl } = list.props;
    expect(refreshControl).toBeDefined();
    expect(
      refreshControl.props.accessibilityLabel === 'Actualitza el feed' ||
        refreshControl.props.title === 'Actualitza el feed',
    ).toBe(true);

    const feedCallsBefore = calls.filter(
      (c) => c.method === 'GET' && c.url.pathname === '/api/posts',
    ).length;

    await act(async () => {
      refreshControl.props.onRefresh();
    });

    expect(await screen.findByText('Segona publicació del feed')).toBeOnTheScreen();
    const feedCallsAfter = calls.filter(
      (c) => c.method === 'GET' && c.url.pathname === '/api/posts',
    ).length;
    expect(feedCallsAfter).toBeGreaterThan(feedCallsBefore);
  });

  it('subscribes the feed to post moderation verdicts and refetches when a post verdict arrives', async () => {
    const pendingPost = makePost(1, {
      author: { id: mockUserProfile.id, name: mockUserProfile.display_name },
      text: 'Publicació pendent de moderació',
      moderation_status: 'pending',
    });
    const approvedPost = { ...pendingPost, moderation_status: 'approved' as const };
    let reads = 0;
    const calls = mockApi({
      posts: () => {
        reads += 1;
        return jsonResponse({
          items: [reads === 1 ? pendingPost : approvedPost],
          next_cursor: null,
        });
      },
    });
    await renderHome();

    expect(await screen.findByText('Publicació pendent de moderació')).toBeOnTheScreen();
    await waitFor(() => expect(mockSocket.listeners.size).toBeGreaterThan(0));

    const feedCallsBefore = calls.filter(
      (c) => c.method === 'GET' && c.url.pathname === '/api/posts',
    ).length;

    await act(async () => {
      mockSocket.listeners.forEach((listener) =>
        listener({
          type: 'moderation.status',
          payload: {
            content_type: 'post',
            content_id: pendingPost.id,
            moderation_status: 'approved',
          },
        }),
      );
    });

    await waitFor(() => {
      const feedCallsAfter = calls.filter(
        (c) => c.method === 'GET' && c.url.pathname === '/api/posts',
      ).length;
      expect(feedCallsAfter).toBeGreaterThan(feedCallsBefore);
    });
  });
});
