import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { AccessibilityInfo, Platform, StyleSheet } from 'react-native';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { pendingResponses } from '../../../../__mocks__/pendingResponses';
import { makeStory, STORY_EVENT_ID } from '../../../../__mocks__/stories';
import i18n from '../../../shared/i18n';
import { colors } from '../../../shared/theme/colors';
import { focusRingShadow } from '../../../shared/theme';
import { saveTokens } from '../../auth/tokenStorage';
import { pickPostImage } from '../../posts/postImage';
import { EventStories } from './EventStories';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});
// The gallery is native: the test decides what the person picks.
jest.mock('../../posts/postImage', () => ({
  ...jest.requireActual('../../posts/postImage'),
  pickPostImage: jest.fn(),
}));

const pick = jest.mocked(pickPostImage);
const PHOTO = { uri: 'file:///moon.jpg', name: 'moon.jpg', type: 'image/jpeg' };
const ADD = 'Afegeix una foto';
const ADD_CAPTION = 'Afegeix';
const SENT = 'Foto enviada. S’està revisant.';
const EMPTY = 'Encara no hi ha fotos. Comparteix la primera!';
const LAIA = 'Foto de Laia de l’esdeveniment';
const ME = {
  id: '01a1bd9a-0000-7000-8000-0000000000aa',
  email: 'ana@example.com',
  display_name: 'Ana',
  avatar_url: null,
  preferred_language: 'ca',
  role: 'user',
};
const SEEN_KEY = `perseida.seenStories.${ME.id}`;

let client: QueryClient;
const pending = pendingResponses();

/** `/api/users/me` answers with ME; every other request goes to `stories`. */
function mockApi(stories: (method: string) => Response | Promise<Response>) {
  const methods: string[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (new URL(request.url).pathname === '/api/users/me') return jsonResponse(ME);
    methods.push(request.method);
    return stories(request.method);
  });
  return methods;
}

function mockList(...stories: ReturnType<typeof makeStory>[]) {
  return mockApi(() => jsonResponse({ stories }));
}

async function renderStories() {
  return render(
    <QueryClientProvider client={client}>
      <EventStories eventId={STORY_EVENT_ID} />
    </QueryClientProvider>,
  );
}

function ringColor(storyId: string) {
  const ring = screen.getByTestId(`story-ring-${storyId}`, { includeHiddenElements: true });
  return StyleSheet.flatten(ring.props.style).borderColor;
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  await SecureStore.deleteItemAsync(SEEN_KEY);
  pick.mockReset();
  pick.mockResolvedValue({ kind: 'picked', image: PHOTO });
});

afterEach(async () => {
  await pending.release();
  client.clear();
  jest.restoreAllMocks();
});

describe('EventStories, states (TG-68 criterion 10)', () => {
  it('has a title and says it is loading', async () => {
    mockApi(() => pending.neverAnswered());

    await renderStories();

    expect(screen.getByRole('header', { name: 'Fotos de les últimes 24 h' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Carregant les fotos')).toBeOnTheScreen();
    expect(screen.queryByText(EMPTY)).toBeNull();
  });

  it('invites to share the first photo when there is none', async () => {
    mockList();

    await renderStories();

    expect(await screen.findByText(EMPTY)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: ADD })).toBeOnTheScreen();
    expect(screen.queryByLabelText('Carregant les fotos')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('reads the empty text out on iOS', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    mockList();

    await renderStories();
    await screen.findByText(EMPTY);

    expect(announce).toHaveBeenCalledWith(EMPTY);
  });

  it('says a final error, with no way to try again', async () => {
    mockApi(() => problemResponse(404, 'EVENT_NOT_FOUND'));

    await renderStories();

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
  });

  it('offers to try again after a transient error', async () => {
    let fail = true;
    mockApi(() =>
      fail
        ? problemResponse(503, 'SESSION_UNAVAILABLE')
        : jsonResponse({ stories: [makeStory(1)] }),
    );
    await renderStories();
    const retry = await screen.findByRole('button', { name: 'Torna-ho a provar' });
    expect(screen.queryByText(EMPTY)).toBeNull();

    fail = false;
    await fireEvent.press(retry);

    expect(await screen.findByRole('button', { name: new RegExp(LAIA) })).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('EventStories, the bubbles (TG-68 criterion 10)', () => {
  it('lets every caption wrap instead of cutting it with larger text (WCAG 1.4.4)', async () => {
    mockList(makeStory(1), makeStory(2, { author: { id: ME.id, name: null } }));

    await renderStories();

    await screen.findByRole('button', { name: `${LAIA}, sense veure` });
    for (const caption of ['Laia', 'Usuari/a #0000aa', ADD_CAPTION]) {
      expect(screen.getByText(caption).props.numberOfLines).toBeUndefined();
    }
  });

  it('shows each photo with its author and an alternative text', async () => {
    mockList(makeStory(1), makeStory(2, { author: { id: ME.id, name: null } }));

    await renderStories();

    expect(await screen.findByRole('button', { name: `${LAIA}, sense veure` })).toBeOnTheScreen();
    expect(screen.getByText('Laia')).toBeOnTheScreen();
    // Without a profile name, the same generic name as in the posts.
    expect(screen.getByText('Usuari/a #0000aa')).toBeOnTheScreen();
    const image = screen.getByTestId(`story-image-${makeStory(1).id}`, {
      includeHiddenElements: true,
    });
    expect(image.props.source).toEqual({ uri: 'http://api.test/media/stories/photo-1.jpg' });
    // The server already gives them newest first.
    expect(
      screen.getAllByRole('button', { name: /Foto de/ }).map((b) => b.props.accessibilityLabel),
    ).toEqual([`${LAIA}, sense veure`, 'Foto de Usuari/a #0000aa de l’esdeveniment, sense veure']);
  });

  it('draws the ring only until the photo is opened, and remembers it', async () => {
    mockList(makeStory(1), makeStory(2));
    await renderStories();
    const [first] = await screen.findAllByRole('button', { name: `${LAIA}, sense veure` });
    await waitFor(() => expect(ringColor(makeStory(1).id)).toBe(colors.dia.brand));

    await fireEvent.press(first!);

    await waitFor(() => expect(ringColor(makeStory(1).id)).toBe('transparent'));
    expect(ringColor(makeStory(2).id)).toBe(colors.dia.brand);
    expect(screen.getByRole('button', { name: LAIA })).toBeOnTheScreen();
    expect(await SecureStore.getItemAsync(SEEN_KEY)).toBe(makeStory(1).id);
  });

  it('shows where the keyboard focus is, and takes it away on leaving', async () => {
    mockList(makeStory(1));
    await renderStories();
    const bubble = await screen.findByRole('button', { name: `${LAIA}, sense veure` });
    const shadow = () =>
      StyleSheet.flatten(
        screen.getByTestId(`story-ring-${makeStory(1).id}`, { includeHiddenElements: true }).props
          .style,
      ).boxShadow;
    expect(shadow()).toBeUndefined();

    await fireEvent(bubble, 'focus');
    expect(shadow()).toBe(focusRingShadow(colors.dia.focusRing));

    await fireEvent(bubble, 'blur');
    expect(shadow()).toBeUndefined();
  });

  it('draws no ring on a photo seen before', async () => {
    await SecureStore.setItemAsync(SEEN_KEY, makeStory(1).id);
    mockList(makeStory(1));

    await renderStories();

    expect(await screen.findByRole('button', { name: LAIA })).toBeOnTheScreen();
    expect(ringColor(makeStory(1).id)).toBe('transparent');
  });

  it.each(['pending', 'in_review'] as const)(
    'tells the author that a %s photo is being reviewed',
    async (status) => {
      mockList(makeStory(1, { status }));

      await renderStories();

      expect(await screen.findByText('En revisió')).toBeOnTheScreen();
      // The ring comes a moment later, once what has been seen is read.
      expect(
        await screen.findByRole('button', { name: `${LAIA}, en revisió, sense veure` }),
      ).toBeOnTheScreen();
      expect(screen.queryByText('Laia')).toBeNull();
    },
  );
});

describe('EventStories, the photo in full (TG-68 criteria 5 and 10)', () => {
  const CLOSE = 'Tanca la foto';

  async function open(...stories: ReturnType<typeof makeStory>[]) {
    mockList(...stories);
    await renderStories();
    await fireEvent.press(await screen.findByRole('button', { name: new RegExp(LAIA) }));
  }

  it('opens the photo touched, and closes it', async () => {
    await open(makeStory(1));

    expect(screen.getByTestId('story-viewer')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: CLOSE }));

    expect(screen.queryByTestId('story-viewer')).toBeNull();
  });

  it('offers to delete only the own photos', async () => {
    await open(makeStory(1));

    expect(screen.queryByRole('button', { name: 'Esborra' })).toBeNull();
  });

  it('offers to delete a photo of the person of the session', async () => {
    await open(makeStory(1, { author: { id: ME.id, name: 'Laia' } }));

    expect(await screen.findByRole('button', { name: 'Esborra' })).toBeOnTheScreen();
  });
});

describe('EventStories, deleting a photo that has just expired', () => {
  it('keeps the photo open and says why, although the list no longer has it', async () => {
    let gone = false;
    mockApi((method) => {
      if (method === 'DELETE') {
        gone = true;
        return problemResponse(404, 'STORY_NOT_FOUND');
      }
      const own = makeStory(1, { author: { id: ME.id, name: 'Laia' } });
      return jsonResponse({ stories: gone ? [] : [own] });
    });
    await renderStories();
    await fireEvent.press(await screen.findByRole('button', { name: new RegExp(LAIA) }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Esborra' }));
    const buttons = screen.getAllByRole('button', { name: 'Esborra' });

    await fireEvent.press(buttons[buttons.length - 1]!);

    expect(await screen.findByText('Aquesta foto ja no està disponible.')).toBeOnTheScreen();
    expect(await screen.findByText(EMPTY)).toBeOnTheScreen();
    expect(screen.getByTestId('story-viewer')).toBeOnTheScreen();
  });
});

describe('EventStories, adding a photo (TG-68 criterion 10)', () => {
  it('uploads the photo picked, says it is being reviewed and asks for the list again', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const methods = mockApi((method) =>
      method === 'POST'
        ? jsonResponse(makeStory(1, { status: 'pending' }), 201)
        : jsonResponse({ stories: [] }),
    );
    await renderStories();
    await screen.findByText(EMPTY);
    expect(screen.queryByText(SENT)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: ADD }));

    expect(await screen.findByText(SENT)).toBeOnTheScreen();
    expect(announce).toHaveBeenCalledWith(SENT);
    await waitFor(() => expect(methods).toEqual(['GET', 'POST', 'GET']));
  });

  it('is busy while the photo goes up, and ignores another tap', async () => {
    mockApi((method) =>
      method === 'POST' ? pending.neverAnswered() : jsonResponse({ stories: [] }),
    );
    await renderStories();
    await screen.findByText(EMPTY);

    await fireEvent.press(screen.getByRole('button', { name: ADD }));
    const add = screen.getByRole('button', { name: ADD });
    await waitFor(() => expect(add.props.accessibilityState).toMatchObject({ busy: true }));
    await fireEvent.press(add);

    expect(pick).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the person picks nothing', async () => {
    pick.mockResolvedValue({ kind: 'canceled' });
    const methods = mockList();
    await renderStories();
    await screen.findByText(EMPTY);

    await fireEvent.press(screen.getByRole('button', { name: ADD }));

    expect(pick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(methods).toEqual(['GET']);
  });

  it('refuses a photo that is too large without sending it', async () => {
    pick.mockResolvedValue({ kind: 'tooLarge' });
    const methods = mockList();
    await renderStories();
    await screen.findByText(EMPTY);

    await fireEvent.press(screen.getByRole('button', { name: ADD }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/5 MB/);
    expect(methods).toEqual(['GET']);
    // The next try starts clean.
    pick.mockResolvedValue({ kind: 'canceled' });
    await fireEvent.press(screen.getByRole('button', { name: ADD }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('reads on iOS why the photo could not be published', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    pick.mockResolvedValue({ kind: 'tooLarge' });
    mockList();
    await renderStories();
    await screen.findByText(EMPTY);

    await fireEvent.press(screen.getByRole('button', { name: ADD }));

    await waitFor(() => expect(announce).toHaveBeenCalledWith(i18n.t('errors.IMAGE_TOO_LARGE')));
  });

  it('reads on iOS that the photos could not be loaded', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    mockApi(() => problemResponse(404, 'EVENT_NOT_FOUND'));

    await renderStories();

    await waitFor(() => expect(announce).toHaveBeenCalledWith(i18n.t('errors.EVENT_NOT_FOUND')));
  });

  it('says why the photo could not be published', async () => {
    mockApi((method) =>
      method === 'POST' ? problemResponse(422, 'INVALID_IMAGE') : jsonResponse({ stories: [] }),
    );
    await renderStories();
    await screen.findByText(EMPTY);

    await fireEvent.press(screen.getByRole('button', { name: ADD }));

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.queryByText(SENT)).toBeNull();
  });
});
