import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { pendingResponses } from '../../../../__mocks__/pendingResponses';
import { EVENT_ID, makePost } from '../../../../__mocks__/posts';
import { focusRingShadow, touch } from '../../../shared/theme';
import { colors } from '../../../shared/theme/colors';
import { saveTokens } from '../../auth/tokenStorage';
import { EventPhotoCarousel } from './EventPhotoCarousel';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

// The two modals have their own tests: here they only show the props the carousel gives them.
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
  NewPostModal: (props: { visible: boolean; eventId?: string; onClose: () => void }) => {
    const { Pressable: MockPressable, Text: MockText } =
      jest.requireActual<typeof import('react-native')>('react-native');
    return props.visible ? (
      <>
        <MockText testID="new-post-modal">{props.eventId ?? 'no-event'}</MockText>
        <MockPressable testID="new-post-modal-close" onPress={props.onClose} />
      </>
    ) : null;
  },
}));

const OTHER = { id: '01a1bd9a-0000-7000-8000-0000000000bb', name: 'Bru' };
const ADD = 'Publica en aquest esdeveniment';
const LOADING = 'Carregant les publicacions';
const PHOTO_ANA = 'Foto de la publicació de Ana';
const PHOTO_BRU = 'Foto de la publicació de Bru';
const PHOTO_CEL = 'Foto de la publicació de Cel';
/** Pages the carousel asks for by itself while it has no photo (limit of the component). */
const MAX_EMPTY_PAGES = 5;

let client: QueryClient;
const pending = pendingResponses();
/** The cursor of every request to the posts of the event (`null` for the first page). */
let cursors: (string | null)[];

/** The posts of the event answer through `posts(cursor)`; the rest of the API is not needed. */
function mockApi(posts: (cursor: string | null) => Response | Promise<Response>) {
  cursors = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    if (!url.pathname.endsWith('/posts')) return jsonResponse({}, 404);
    const cursor = url.searchParams.get('cursor');
    cursors.push(cursor);
    return posts(cursor);
  });
}

const page = (items: ReturnType<typeof makePost>[], next: string | null = null) =>
  jsonResponse({ items, next_cursor: next });
const photo = (n: number, overrides: Record<string, unknown> = {}) =>
  makePost(n, { image_url: `/media/posts/p${n}.jpg`, ...overrides });
const bru = (n: number) => photo(n, { author: OTHER });

async function renderCarousel() {
  return render(
    <QueryClientProvider client={client}>
      <EventPhotoCarousel eventId={EVENT_ID} />
    </QueryClientProvider>,
  );
}

/** Names of the photo buttons of the row, in order. */
function photoNames() {
  return within(screen.getByTestId('event-photo-carousel'))
    .queryAllByRole('button')
    .map((b) => b.props.accessibilityLabel);
}

type Node = ReturnType<typeof screen.getByTestId>;

/** The closest ancestor that is a native view (the composites in between do not count). */
function hostParent(node: Node) {
  let parent: Node | null = node.parent;
  while (parent && typeof parent.type !== 'string') parent = parent.parent;
  return parent;
}

/** With no photo there is no empty-state text at all: neither the old sentence nor its raw key. */
function expectNoEmptyText() {
  expect(screen.queryByText(/Encara no hi ha fotos/)).toBeNull();
  expect(screen.queryByText('posts.strip.empty')).toBeNull();
}

function sizeOf(node: { props: { style?: unknown } }) {
  return StyleSheet.flatten(node.props.style as never) as {
    width?: number;
    height?: number;
    minWidth?: number;
    minHeight?: number;
  };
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

describe('EventPhotoCarousel (TG-950 T5)', () => {
  it('has a heading with the title of the event posts', async () => {
    mockApi(() => page([]));
    await renderCarousel();

    expect(screen.getByRole('header', { name: "Publicacions de l'esdeveniment" })).toBeTruthy();
  });

  it('shows a big photo button per post with a photo, named after its author, in the API order', async () => {
    mockApi(() => page([bru(2), photo(1)]));
    await renderCarousel();

    const second = await screen.findByRole('button', { name: PHOTO_BRU });
    expect(photoNames()).toEqual([PHOTO_BRU, PHOTO_ANA]);
    expect(second.props.accessibilityLabel).toBe(PHOTO_BRU);
    const [image] = screen.root!.queryAll(
      (node) => node.type === 'Image' && String(node.props.source?.uri).endsWith('p2.jpg'),
    );
    expect(image.props.source).toEqual({ uri: expect.stringContaining('/media/posts/p2.jpg') });
  });

  it('gives the accessible name only once: the image inside does not repeat it', async () => {
    mockApi(() => page([photo(1)]));
    await renderCarousel();

    await screen.findByRole('button', { name: PHOTO_ANA });
    expect(screen.getAllByLabelText(PHOTO_ANA)).toHaveLength(1);
  });

  it('shows only the photo: no visible name or text', async () => {
    mockApi(() => page([photo(1, { text: 'Cel net' })]));
    await renderCarousel();

    const tile = await screen.findByRole('button', { name: PHOTO_ANA });
    expect(within(tile).queryByText('Ana')).toBeNull();
    expect(within(tile).queryByText('Cel net')).toBeNull();
  });

  it('does not show the posts without a photo, not even as a text piece', async () => {
    mockApi(() => page([makePost(2, { text: 'Cel net a Montsec' }), photo(1)]));
    await renderCarousel();

    await screen.findByRole('button', { name: PHOTO_ANA });
    expect(screen.queryByText('Cel net a Montsec')).toBeNull();
    expect(photoNames()).toEqual([PHOTO_ANA]);
  });

  it('shows small square thumbnails (width equal to height, touch.large), not tall rectangles', async () => {
    mockApi(() => page([photo(1)]));
    await renderCarousel();

    const { width, height } = sizeOf(await screen.findByRole('button', { name: PHOTO_ANA }));
    expect(width).toBe(touch.large);
    expect(height).toBe(width);
    expect(width).toBeGreaterThanOrEqual(touch.min);
  });

  it('lays the photos out in a horizontal row (a FlatList)', async () => {
    mockApi(() => page([bru(3), makePost(2, { text: 'Només text' }), photo(1)]));
    await renderCarousel();
    await screen.findByRole('button', { name: PHOTO_ANA });

    const row = screen.getByTestId('event-photo-carousel');
    expect(row.props.horizontal).toBe(true);
    expect(photoNames()).toEqual([PHOTO_BRU, PHOTO_ANA]);
    // The title and the add button are not part of the row.
    expect(within(row).queryByRole('header')).toBeNull();
    expect(within(row).queryByRole('button', { name: ADD })).toBeNull();
  });

  it('has the title alone in its row: the add button is not next to the title', async () => {
    mockApi(() => page([photo(1)]));
    await renderCarousel();

    await screen.findByRole('button', { name: PHOTO_ANA });
    const title = screen.getByRole('header', { name: "Publicacions de l'esdeveniment" });
    expect(within(title.parent!).queryByRole('button', { name: ADD })).toBeNull();
  });

  it('has a round add button, at least touch.min, outside the list and beside it in the same row', async () => {
    mockApi(() => page([photo(1)]));
    await renderCarousel();

    await screen.findByRole('button', { name: PHOTO_ANA });
    const add = screen.getByRole('button', { name: ADD });
    const { width, height, minWidth, minHeight } = sizeOf(add);
    expect(width ?? minWidth).toBeGreaterThanOrEqual(touch.min);
    expect(height ?? minHeight).toBeGreaterThanOrEqual(touch.min);
    expect(width).toBe(height);
    expect(StyleSheet.flatten(add.props.style as never).borderRadius).toBeGreaterThanOrEqual(
      width! / 2,
    );

    const list = screen.getByTestId('event-photo-carousel');
    // Not inside the list, so scrolling the photos never moves it...
    expect(within(list).queryByRole('button', { name: ADD })).toBeNull();
    // ...and a direct sibling of the list, in a row where the list takes the free space.
    const row = hostParent(list)!;
    expect(hostParent(add)).toBe(row);
    expect(StyleSheet.flatten(row.props.style as never).flexDirection).toBe('row');
    expect(StyleSheet.flatten(list.props.style as never).flex).toBe(1);
  });

  it('keeps the title row (header) above the row of photos and the add button', async () => {
    mockApi(() => page([photo(1)]));
    await renderCarousel();

    await screen.findByRole('button', { name: PHOTO_ANA });
    const tree = JSON.stringify(screen.toJSON());
    const order = [
      tree.indexOf(JSON.stringify("Publicacions de l'esdeveniment")),
      tree.indexOf('"event-photo-carousel"'),
      tree.indexOf(JSON.stringify(ADD)),
    ];
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
  });

  it('has no «see all» button', async () => {
    mockApi(() => page([photo(1)], 'c1'));
    await renderCarousel();

    await screen.findByRole('button', { name: PHOTO_ANA });
    expect(
      screen.queryByRole('button', { name: /Veure tot|Mostra-ho tot|Carrega'n més/ }),
    ).toBeNull();
  });

  it('opens the photo viewer with the photo and its author, and closes it', async () => {
    mockApi(() => page([bru(2), makePost(1)]));
    await renderCarousel();
    expect(screen.queryByTestId('photo-viewer')).toBeNull();

    await fireEvent.press(await screen.findByRole('button', { name: PHOTO_BRU }));

    const viewer = await screen.findByTestId('photo-viewer');
    expect(viewer).toHaveTextContent(/\/media\/posts\/p2\.jpg\|Bru$/);

    await fireEvent.press(screen.getByTestId('photo-viewer-close'));
    expect(screen.queryByTestId('photo-viewer')).toBeNull();
  });

  it('opens the new post modal with this event already chosen', async () => {
    mockApi(() => page([makePost(1)]));
    await renderCarousel();
    expect(screen.queryByTestId('new-post-modal')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: ADD }));

    expect(screen.getByTestId('new-post-modal')).toHaveTextContent(EVENT_ID);
  });

  it('closes the new post modal and it disappears', async () => {
    mockApi(() => page([makePost(1)]));
    await renderCarousel();
    await fireEvent.press(screen.getByRole('button', { name: ADD }));
    expect(screen.getByTestId('new-post-modal')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('new-post-modal-close'));

    expect(screen.queryByTestId('new-post-modal')).toBeNull();
  });

  describe('focus ring (2.4.7)', () => {
    const ring = focusRingShadow(colors.dia.focusRing);
    const rings = () => JSON.stringify(screen.toJSON()).split(ring).length - 1;

    it('shows the focus ring on the focused thumbnail only, and blur removes it', async () => {
      mockApi(() => page([bru(2), photo(1)]));
      await renderCarousel();
      const first = await screen.findByRole('button', { name: PHOTO_BRU });
      expect(rings()).toBe(0);

      await fireEvent(first, 'focus');
      expect(rings()).toBe(1);
      expect(StyleSheet.flatten(first.props.style as never).boxShadow).toBe(ring);
      expect(
        StyleSheet.flatten(screen.getByRole('button', { name: PHOTO_ANA }).props.style as never)
          .boxShadow,
      ).toBeUndefined();
      expect(
        StyleSheet.flatten(screen.getByRole('button', { name: ADD }).props.style as never)
          .boxShadow,
      ).toBeUndefined();

      await fireEvent(first, 'blur');
      expect(rings()).toBe(0);
    });

    it('shows the focus ring on the add button only, and blur removes it', async () => {
      mockApi(() => page([photo(1)]));
      await renderCarousel();
      await screen.findByRole('button', { name: PHOTO_ANA });
      const add = screen.getByRole('button', { name: ADD });
      expect(rings()).toBe(0);

      await fireEvent(add, 'focus');
      expect(rings()).toBe(1);
      expect(StyleSheet.flatten(add.props.style as never).boxShadow).toBe(ring);
      expect(
        StyleSheet.flatten(screen.getByRole('button', { name: PHOTO_ANA }).props.style as never)
          .boxShadow,
      ).toBeUndefined();

      await fireEvent(add, 'blur');
      expect(rings()).toBe(0);
    });
  });

  describe('without photos', () => {
    const listFlex = () =>
      StyleSheet.flatten(screen.getByTestId('event-photo-carousel').props.style as never).flex;

    it('gives the list no room (no flex, see the story test) and keeps the add button alone on the left', async () => {
      mockApi(() => page([]));
      await renderCarousel();
      await waitFor(() => expect(screen.queryByLabelText(LOADING)).toBeNull());

      expect(photoNames()).toEqual([]);
      expect(listFlex()).toBeUndefined();
      const add = screen.getByRole('button', { name: ADD });
      const row = hostParent(screen.getByTestId('event-photo-carousel'))!;
      expect(hostParent(add)).toBe(row);
      expect(StyleSheet.flatten(row.props.style as never).flexDirection).toBe('row');
      // Row order: the (empty) list comes first, then the add button, so the button is at the start.
      const tree = JSON.stringify(screen.toJSON());
      expect(tree.indexOf('"event-photo-carousel"')).toBeLessThan(
        tree.indexOf(JSON.stringify(ADD)),
      );
      expect(StyleSheet.flatten(row.props.style as never).justifyContent).toBeUndefined();
    });

    it('gives the list the free space (flex 1) once there are photos', async () => {
      mockApi(() => page([photo(1)]));
      await renderCarousel();
      await screen.findByRole('button', { name: PHOTO_ANA });

      expect(listFlex()).toBe(1);
    });
  });

  describe('states', () => {
    it('shows a loading state, and the add button is there already', async () => {
      mockApi(() => pending.neverAnswered());
      await renderCarousel();

      expect(screen.getByLabelText(LOADING)).toBeTruthy();
      expect(screen.getByRole('button', { name: ADD })).toBeTruthy();
    });

    it('shows only the add button, with no text, when the event has no photos', async () => {
      mockApi(() => page([]));
      await renderCarousel();

      await waitFor(() => expect(screen.queryByLabelText(LOADING)).toBeNull());
      expect(screen.getByRole('button', { name: ADD })).toBeTruthy();
      expectNoEmptyText();
      expect(photoNames()).toEqual([]);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('shows only the add button, with no text, when there are only text posts', async () => {
      mockApi(() => page([makePost(1, { text: 'Només text' })]));
      await renderCarousel();

      await waitFor(() => expect(screen.queryByLabelText(LOADING)).toBeNull());
      expect(screen.getByRole('button', { name: ADD })).toBeTruthy();
      expect(screen.queryByText('Només text')).toBeNull();
      expectNoEmptyText();
    });

    it('does not show any empty text when there is a photo', async () => {
      mockApi(() => page([photo(1)]));
      await renderCarousel();

      await screen.findByRole('button', { name: PHOTO_ANA });
      expectNoEmptyText();
    });

    it('shows a transient error in a live region, reads it out and retries', async () => {
      let fail = true;
      mockApi(() => (fail ? problemResponse(503, 'INTERNAL_ERROR') : page([photo(1)])));
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
      announce.mockClear();
      await renderCarousel();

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
      await renderCarousel();

      expect(await screen.findByRole('alert')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
      expectNoEmptyText();
    });
  });

  describe('pages', () => {
    const pages = (cursor: string | null) =>
      cursor === null
        ? page([photo(1)], 'c1')
        : cursor === 'c1'
          ? page([bru(2)], 'c2')
          : page([photo(3, { author: { id: OTHER.id, name: 'Cel' } })]);

    it('gathers the photos of all the loaded pages, newest first', async () => {
      mockApi(pages);
      await renderCarousel();
      await screen.findByRole('button', { name: PHOTO_ANA });

      await fireEvent(screen.getByTestId('event-photo-carousel'), 'endReached');
      await screen.findByRole('button', { name: PHOTO_BRU });
      await fireEvent(screen.getByTestId('event-photo-carousel'), 'endReached');
      await screen.findByRole('button', { name: PHOTO_CEL });

      expect(photoNames()).toEqual([PHOTO_ANA, PHOTO_BRU, PHOTO_CEL]);
    });

    it('does not ask for the next page while the end of the row is not reached', async () => {
      mockApi(pages);
      await renderCarousel();
      await screen.findByRole('button', { name: PHOTO_ANA });

      expect(cursors).toEqual([null]);
    });

    it('asks for the next page when the end of the row is reached', async () => {
      mockApi(pages);
      await renderCarousel();
      await screen.findByRole('button', { name: PHOTO_ANA });

      await fireEvent(screen.getByTestId('event-photo-carousel'), 'endReached');

      await screen.findByRole('button', { name: PHOTO_BRU });
      expect(cursors).toEqual([null, 'c1']);
    });

    it('asks for nothing at the end of the row when there is no next page', async () => {
      mockApi(() => page([photo(1)]));
      await renderCarousel();
      await screen.findByRole('button', { name: PHOTO_ANA });

      await fireEvent(screen.getByTestId('event-photo-carousel'), 'endReached');

      expect(cursors).toEqual([null]);
    });

    it('does not ask twice for the same page while it is loading, and shows a spinner at the end', async () => {
      mockApi((cursor) => (cursor === null ? page([photo(1)], 'c1') : pending.neverAnswered()));
      await renderCarousel();
      await screen.findByRole('button', { name: PHOTO_ANA });
      expect(screen.queryByLabelText(LOADING)).toBeNull();

      const row = screen.getByTestId('event-photo-carousel');
      await fireEvent(row, 'endReached');
      await fireEvent(row, 'endReached');

      expect(await screen.findByLabelText(LOADING)).toBeTruthy();
      expect(cursors).toEqual([null, 'c1']);
      expect(screen.getByRole('button', { name: PHOTO_ANA })).toBeTruthy();
    });

    it('keeps asking for pages by itself while there is no photo yet, until it finds one', async () => {
      mockApi((cursor) =>
        cursor === null
          ? page([makePost(1, { text: 'Només text' })], 'c1')
          : cursor === 'c1'
            ? page([makePost(2, { text: 'Més text' })], 'c2')
            : page([photo(3)]),
      );
      await renderCarousel();

      expect(await screen.findByRole('button', { name: PHOTO_ANA })).toBeTruthy();
      expect(cursors).toEqual([null, 'c1', 'c2']);
      expectNoEmptyText();
    });

    it('gives up after the limit of pages without a photo and keeps only the add button, with no text', async () => {
      // Every page is text only and always has a next one.
      mockApi(() => page([makePost(1, { text: 'Només text' })], `c${cursors.length}`));
      await renderCarousel();

      await waitFor(() => expect(cursors).toHaveLength(MAX_EMPTY_PAGES));
      await waitFor(() => expect(screen.queryByLabelText(LOADING)).toBeNull());
      expectNoEmptyText();
      // Nothing else is asked for afterwards.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(cursors).toHaveLength(MAX_EMPTY_PAGES);
      expect(screen.getByRole('button', { name: ADD })).toBeTruthy();
    });

    it('does not loop asking for pages when the next page fails and there is still no photo', async () => {
      mockApi((cursor) =>
        cursor === null
          ? page([makePost(1, { text: 'Només text' })], 'c1')
          : problemResponse(404, 'EVENT_NOT_FOUND'),
      );
      await renderCarousel();

      expect(await screen.findByRole('alert')).toBeTruthy();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(cursors).toEqual([null, 'c1']);
    });

    it('shows the error of the next page in a live region, reads it out, keeps the photos and retries', async () => {
      let fail = true;
      mockApi((cursor) =>
        cursor === null
          ? page([photo(1)], 'c1')
          : fail
            ? problemResponse(503, 'INTERNAL_ERROR')
            : page([bru(2)]),
      );
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
      announce.mockClear();
      await renderCarousel();
      await screen.findByRole('button', { name: PHOTO_ANA });

      await fireEvent(screen.getByTestId('event-photo-carousel'), 'endReached');

      const alert = await screen.findByRole('alert');
      expect(alert.props.accessibilityLiveRegion).toBe('polite');
      expect(announce).toHaveBeenCalledWith(alert.props.children);
      expect(screen.getByRole('button', { name: PHOTO_ANA })).toBeTruthy();
      expect(screen.getByRole('button', { name: ADD })).toBeTruthy();

      fail = false;
      await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

      expect(await screen.findByRole('button', { name: PHOTO_BRU })).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });
});
