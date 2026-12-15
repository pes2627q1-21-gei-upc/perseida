import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { pendingResponses } from '../../../../__mocks__/pendingResponses';
import { EVENT_ID, makePost } from '../../../../__mocks__/posts';
import { touch } from '../../../shared/theme';
import { saveTokens } from '../../auth/tokenStorage';
import { EventPostsStrip } from './EventPostsStrip';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

// The two modals have their own tests: here they only show the props the strip gives them.
jest.mock('./PhotoViewerModal', () => ({
  PhotoViewerModal: (props: {
    photo: { uri: string; author: string } | null;
    onClose: () => void;
  }) => {
    const { Pressable: MockPressable, Text: MockText } =
      jest.requireActual<typeof import('react-native')>('react-native');
    if (!props.photo) return null;
    return (
      <>
        <MockText testID="photo-viewer">{`${props.photo.uri}|${props.photo.author}`}</MockText>
        <MockPressable testID="photo-viewer-close" onPress={props.onClose} />
      </>
    );
  },
}));
jest.mock('./NewPostModal', () => ({
  NewPostModal: (props: { visible: boolean; eventId?: string }) => {
    const { Text: MockText } = jest.requireActual<typeof import('react-native')>('react-native');
    return props.visible ? (
      <MockText testID="new-post-modal">{props.eventId ?? 'no-event'}</MockText>
    ) : null;
  },
}));

const ME = {
  id: '01a1bd9a-0000-7000-8000-0000000000aa',
  email: 'ana@example.com',
  display_name: 'Ana',
  avatar_url: null,
  preferred_language: 'ca',
  role: 'user',
};
const OTHER = { id: '01a1bd9a-0000-7000-8000-0000000000bb', name: 'Bru' };
const ADD = 'Publica en aquest esdeveniment';

let client: QueryClient;
const pending = pendingResponses();

/** `/api/users/me` answers with ME, the best photo has no votes; the rest goes to `posts`. */
function mockApi(posts: () => Response | Promise<Response>) {
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const { pathname } = new URL(request.url);
    if (pathname === '/api/users/me') return jsonResponse(ME);
    if (pathname.endsWith('/best-photo')) return jsonResponse({ post: null });
    return posts();
  });
}

const page = (items: ReturnType<typeof makePost>[]) => jsonResponse({ items, next_cursor: null });

async function renderStrip() {
  return render(
    <QueryClientProvider client={client}>
      <EventPostsStrip eventId={EVENT_ID} />
    </QueryClientProvider>,
  );
}

/** The style of the host node behind a button, flattened. */
function buttonStyle(button: { props: { style?: unknown } }) {
  return StyleSheet.flatten(button.props.style as never) as { width?: number; height?: number };
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(async () => {
  await pending.release();
  client.clear();
  jest.restoreAllMocks();
});

const PHOTO_ANA = 'Foto de la publicació de Ana';
const PHOTO_BRU = 'Foto de la publicació de Bru';

describe('EventPostsStrip (TG-950 T2)', () => {
  it('has a heading with the title of the event posts', async () => {
    mockApi(() => page([]));
    await renderStrip();

    expect(screen.getByRole('header', { name: "Publicacions de l'esdeveniment" })).toBeTruthy();
  });

  it('shows a thumbnail button per post with a photo, named after its author', async () => {
    mockApi(() =>
      page([
        makePost(2, { author: OTHER, image_url: '/media/posts/b.jpg' }),
        makePost(1, { image_url: '/media/posts/a.jpg' }),
      ]),
    );
    await renderStrip();

    const bru = await screen.findByRole('button', { name: PHOTO_BRU });
    expect(screen.getByRole('button', { name: PHOTO_ANA })).toBeTruthy();
    const image = within(bru).getByLabelText(PHOTO_BRU);
    expect(image.props.source).toEqual({ uri: expect.stringContaining('/media/posts/b.jpg') });
  });

  it('shows only the photo in the thumbnail: no visible name or text', async () => {
    mockApi(() => page([makePost(1, { image_url: '/media/posts/a.jpg', text: 'Cel net' })]));
    await renderStrip();

    const tile = await screen.findByRole('button', { name: PHOTO_ANA });
    expect(within(tile).queryByText('Ana')).toBeNull();
    expect(within(tile).queryByText('Cel net')).toBeNull();
  });

  it('does not show the posts without a photo, not even as a text piece', async () => {
    mockApi(() =>
      page([
        makePost(2, { text: 'Cel net a Montsec' }),
        makePost(1, { image_url: '/media/posts/a.jpg' }),
      ]),
    );
    await renderStrip();

    await screen.findByRole('button', { name: PHOTO_ANA });
    expect(screen.queryByText('Cel net a Montsec')).toBeNull();
    expect(screen.queryByRole('button', { name: /Cel net a Montsec/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Publicació de/ })).toBeNull();
  });

  it('gives every thumbnail and the add button a touch target of at least touch.min, square', async () => {
    mockApi(() => page([makePost(1, { image_url: '/media/posts/a.jpg' })]));
    await renderStrip();

    const tile = await screen.findByRole('button', { name: PHOTO_ANA });
    const add = screen.getByRole('button', { name: ADD });
    for (const button of [tile, add]) {
      const { width, height } = buttonStyle(button);
      expect(width).toBeGreaterThanOrEqual(touch.min);
      expect(height).toBe(width);
    }
  });

  it('lays the thumbnails out in a horizontal row, with the add button after the last one', async () => {
    mockApi(() =>
      page([
        makePost(3, { author: OTHER, image_url: '/media/posts/b.jpg' }),
        makePost(2, { text: 'Només text' }),
        makePost(1, { image_url: '/media/posts/a.jpg' }),
      ]),
    );
    await renderStrip();
    await screen.findByRole('button', { name: PHOTO_ANA });

    const row = screen.getByTestId('event-posts-strip');
    expect(row.props.horizontal).toBe(true);
    const names = within(row)
      .getAllByRole('button')
      .map((b) => b.props.accessibilityLabel);
    expect(names).toEqual([PHOTO_BRU, PHOTO_ANA, ADD]);
  });

  it('opens the photo viewer with the photo and its author, and closes it', async () => {
    mockApi(() =>
      page([makePost(2, { author: OTHER, image_url: '/media/posts/b.jpg' }), makePost(1)]),
    );
    await renderStrip();
    expect(screen.queryByTestId('photo-viewer')).toBeNull();

    await fireEvent.press(await screen.findByRole('button', { name: PHOTO_BRU }));

    const viewer = await screen.findByTestId('photo-viewer');
    expect(viewer).toHaveTextContent(/\/media\/posts\/b\.jpg\|Bru$/);

    await fireEvent.press(screen.getByTestId('photo-viewer-close'));
    expect(screen.queryByTestId('photo-viewer')).toBeNull();
  });

  it('opens the new post modal with this event already chosen', async () => {
    mockApi(() => page([makePost(1)]));
    await renderStrip();
    expect(screen.queryByTestId('new-post-modal')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: ADD }));

    expect(screen.getByTestId('new-post-modal')).toHaveTextContent(EVENT_ID);
  });

  it('shows a loading state, and the add button is there already', async () => {
    mockApi(() => pending.neverAnswered());
    await renderStrip();

    expect(screen.getByLabelText('Carregant les publicacions')).toBeTruthy();
    expect(screen.getByRole('button', { name: ADD })).toBeTruthy();
  });

  it('says so, politely, when the event has no photos, and still offers the add button', async () => {
    mockApi(() => page([]));
    await renderStrip();

    const empty = await screen.findByText("Encara no hi ha fotos d'aquest esdeveniment");
    expect(empty.props.accessibilityLiveRegion).toBe('polite');
    expect(screen.getByRole('button', { name: ADD })).toBeTruthy();
  });

  it('shows the empty message when there are only text posts', async () => {
    mockApi(() => page([makePost(1, { text: 'Només text' })]));
    await renderStrip();

    expect(await screen.findByText("Encara no hi ha fotos d'aquest esdeveniment")).toBeTruthy();
    expect(screen.queryByText('Només text')).toBeNull();
    expect(screen.getByRole('button', { name: ADD })).toBeTruthy();
  });

  it('does not show the empty message when there is a photo', async () => {
    mockApi(() => page([makePost(1, { image_url: '/media/posts/a.jpg' })]));
    await renderStrip();

    await screen.findByRole('button', { name: PHOTO_ANA });
    expect(screen.queryByText("Encara no hi ha fotos d'aquest esdeveniment")).toBeNull();
  });

  it('shows a transient error in a live region, reads it out and retries', async () => {
    let fail = true;
    mockApi(() =>
      fail
        ? problemResponse(503, 'INTERNAL_ERROR')
        : page([makePost(1, { image_url: '/media/a.jpg' })]),
    );
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    await renderStrip();

    const alert = await screen.findByRole('alert');
    expect(alert.props.accessibilityLiveRegion).toBe('polite');
    expect(announce).toHaveBeenCalledWith(alert.props.children);
    expect(screen.getByRole('button', { name: ADD })).toBeTruthy();
    const retry = screen.getByRole('button', { name: 'Torna-ho a provar' });
    expect(retry.props.accessibilityHint).toBe('Torna a carregar les publicacions');

    fail = false;
    await fireEvent.press(retry);

    expect(await screen.findByRole('button', { name: PHOTO_ANA })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers no retry when the error is not transient', async () => {
    mockApi(() => problemResponse(404, 'EVENT_NOT_FOUND'));
    await renderStrip();

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
  });

  it('has no «more» button: only the first page is shown', async () => {
    mockApi(() =>
      jsonResponse({
        items: [makePost(1, { image_url: '/media/posts/a.jpg' })],
        next_cursor: 'c1',
      }),
    );
    await renderStrip();

    await screen.findByRole('button', { name: PHOTO_ANA });
    expect(screen.queryByRole('button', { name: "Carrega'n més" })).toBeNull();
  });
});
