import { freezeUpdatedAt, setConnection, updatedAtText } from '../../../../__mocks__/updatedAt';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { BottomTabBarHeightContext } from 'expo-router/tabs';
import { AccessibilityInfo, Platform, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import {
  makeMessage,
  makeOutingRoom,
  makeRoom,
  makeSubscribedEvent,
} from '../../../../__mocks__/chat';
import { myOuting, otherOuting } from '../../../../__mocks__/outings';
import { pendingResponses } from '../../../../__mocks__/pendingResponses';
import { mockUserProfile } from '../../../../__mocks__/profile';
import { type AppError, networkError } from '../../../shared/errors';
import type { SocketStatus } from '../../../shared/realtime';
import { spacing } from '../../../shared/theme';
import { saveTokens } from '../../auth/tokenStorage';
import { directChatKeys } from '../../direct-chat/keys';
import { ChatRoomsScreen } from './ChatRoomsScreen';

const mockRouter = {
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
  push: jest.fn(),
  replace: jest.fn(),
};
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const SUBSCRIPTIONS = '/api/me/subscriptions';
const ROOMS = '/api/chat/rooms';
const CONVERSATIONS = '/api/direct-conversations';
const ME = '/api/users/me';

const leonids = makeSubscribedEvent(1, { title: 'Leonids', starts_at: '2026-12-02T00:00:00Z' });
const geminids = makeSubscribedEvent(2, { title: 'Geminids', starts_at: '2026-12-14T00:00:00Z' });
const eclipse = makeSubscribedEvent(3, { title: 'Eclipsi', starts_at: '2026-12-20T00:00:00Z' });

// The connection is its own test (useRooms.realtime.test, useSocket.test): here it stays quiet.
const mockOpenSocket = {
  status: 'open' as SocketStatus,
  error: null as AppError | null,
  subscribePrivate: jest.fn(() => () => undefined),
  reconnect: jest.fn(),
};
let mockSocket = mockOpenSocket;
jest.mock('../../../shared/realtime', () => ({ useSocket: () => mockSocket }));

let client: QueryClient;
let fetchSpy: jest.SpyInstance;
let answers: Record<string, () => Response>;

function requestsTo(path: string) {
  return fetchSpy.mock.calls
    .map(([input]) => input as Request)
    .filter((request) => new URL(request.url).pathname === path);
}

function roomOf(event: { id: string }, text: string, sentAt: string, authorName = 'Laia') {
  return makeRoom({
    id: `room-${event.id}`,
    event_id: event.id,
    last_message: makeMessage(1, {
      text,
      sent_at: sentAt,
      author: { id: 'author-1', name: authorName },
    }),
  });
}

async function renderScreen(
  options: { tabBarHeight?: number; insets?: typeof SAFE_AREA.insets } = {},
) {
  await render(
    <SafeAreaProvider initialMetrics={{ ...SAFE_AREA, insets: options.insets ?? SAFE_AREA.insets }}>
      <QueryClientProvider client={client}>
        <BottomTabBarHeightContext.Provider value={options.tabBarHeight}>
          <ChatRoomsScreen />
        </BottomTabBarHeightContext.Provider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

/** The list reads everything again, as it does when the socket says there is something new. */
async function readAgain() {
  await act(async () => {
    await client.invalidateQueries();
  });
}

/** From now on the requests to `path` stay on their way. */
function leaveUnanswered(path: string) {
  const answered = fetchSpy.getMockImplementation()!;
  fetchSpy.mockImplementation((input) =>
    new URL((input as Request).url).pathname === path ? pending.neverAnswered() : answered(input),
  );
}

function roomIds() {
  return screen.getAllByTestId(/^chat-room-/).map((node) => node.props.testID as string);
}

beforeEach(async () => {
  mockSocket = mockOpenSocket;
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  answers = {
    [SUBSCRIPTIONS]: () => jsonResponse([leonids, geminids]),
    [ROOMS]: () => jsonResponse([]),
    [CONVERSATIONS]: () => jsonResponse([]),
    [ME]: () => jsonResponse(mockUserProfile),
  };
  fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const { pathname } = new URL((input as Request).url);
    return (answers[pathname] ?? (() => problemResponse(404, 'NOT_FOUND')))();
  });
});

// Requests a test leaves on their way (to see the screen while it loads), answered once it is gone.
const pending = pendingResponses();

afterEach(async () => {
  await pending.release();
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('ChatRoomsScreen (TG-469)', () => {
  it('has the title of the screen as a header', async () => {
    await renderScreen();

    expect(screen.getByRole('header', { name: 'Xat' })).toBeOnTheScreen();
  });

  it('asks for the subscriptions and the rooms of the session, with its token', async () => {
    await renderScreen();

    await screen.findByText('Leonids');
    expect(requestsTo(SUBSCRIPTIONS)[0]?.headers.get('Authorization')).toBe('Bearer access-1');
    expect(requestsTo(ROOMS)[0]?.headers.get('Authorization')).toBe('Bearer access-1');
  });

  it('labels the spinner for screen readers while it is loading', async () => {
    fetchSpy.mockImplementation(() => pending.neverAnswered());

    await renderScreen();

    expect(screen.getByLabelText('Carregant sales de xat')).toBeOnTheScreen();
  });

  it('lists the subscribed events with their last message, newest message first', async () => {
    answers[SUBSCRIPTIONS] = () => jsonResponse([leonids, geminids, eclipse]);
    answers[ROOMS] = () =>
      jsonResponse([
        roomOf(leonids, 'Vell', '2026-11-17T10:00:00Z', 'Marc'),
        roomOf(eclipse, 'Nou', '2026-11-19T10:00:00Z', 'Anna'),
      ]);

    await renderScreen();

    expect(await screen.findByText('Anna: Nou')).toBeOnTheScreen();
    expect(screen.getByText('Marc: Vell')).toBeOnTheScreen();
    expect(roomIds()).toEqual([
      `chat-room-${eclipse.id}`,
      `chat-room-${leonids.id}`,
      `chat-room-${geminids.id}`,
    ]);
  });

  it('lists an event without a room yet, saying there are no messages', async () => {
    answers[SUBSCRIPTIONS] = () => jsonResponse([leonids]);

    await renderScreen();

    expect(await screen.findByText('Leonids')).toBeOnTheScreen();
    expect(screen.getByText('Encara no hi ha missatges')).toBeOnTheScreen();
  });

  it('does not list the rooms of events the person is not subscribed to', async () => {
    answers[SUBSCRIPTIONS] = () => jsonResponse([leonids]);
    answers[ROOMS] = () =>
      jsonResponse([
        roomOf(leonids, 'Hola', '2026-11-17T10:00:00Z'),
        roomOf(eclipse, 'Intrús', '2026-11-18T10:00:00Z'),
      ]);

    await renderScreen();

    await screen.findByText('Leonids');
    expect(screen.queryByText('Eclipsi')).toBeNull();
    expect(roomIds()).toEqual([`chat-room-${leonids.id}`]);
  });

  it('names the list for screen readers', async () => {
    await renderScreen();

    await screen.findByText('Leonids');
    expect(screen.getByLabelText('Xats')).toBeOnTheScreen();
  });

  it('opens the room of an event when its row is tapped (US TG-64 criteri 14)', async () => {
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: /^Leonids/ }));

    expect(mockRouter.push).toHaveBeenCalledWith(`/chat/${leonids.id}`);
  });
});

describe('ChatRoomsScreen without subscriptions', () => {
  beforeEach(() => {
    answers[SUBSCRIPTIONS] = () => jsonResponse([]);
  });

  it('explains there is nothing to show and invites to explore the events', async () => {
    await renderScreen();

    expect(
      await screen.findByText(
        "Encara no t'has subscrit a cap esdeveniment. Subscriu-te'n a un per xerrar amb la comunitat.",
      ),
    ).toBeOnTheScreen();
  });

  it('opens the events tab from the button', async () => {
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: 'Explora els esdeveniments' }));

    expect(mockRouter.push).toHaveBeenCalledWith('/events');
  });

  it('shows no list', async () => {
    await renderScreen();

    await screen.findByRole('button', { name: 'Explora els esdeveniments' });
    expect(screen.queryByTestId('chat-rooms-list')).toBeNull();
  });
});

describe('ChatRoomsScreen errors', () => {
  it('shows the text of the error code and invites to try again when it is transient', async () => {
    answers[SUBSCRIPTIONS] = () => problemResponse(503, 'SESSION_UNAVAILABLE');

    await renderScreen();

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(
      screen.getByText(
        "No podem comprovar la teva sessió ara mateix. Torna-ho a provar d'aquí a una estona.",
      ),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Torna-ho a provar' })).toBeOnTheScreen();
  });

  it('shows the error too when only the rooms fail', async () => {
    answers[ROOMS] = () => problemResponse(503, 'DATABASE_UNAVAILABLE');

    await renderScreen();

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.queryByText('Leonids')).toBeNull();
  });

  it('asks again when the person tries again', async () => {
    answers[SUBSCRIPTIONS] = () => problemResponse(503, 'SESSION_UNAVAILABLE');
    await renderScreen();
    await screen.findByRole('alert');
    answers[SUBSCRIPTIONS] = () => jsonResponse([leonids]);

    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    expect(await screen.findByText('Leonids')).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers no retry when the error is final', async () => {
    answers[SUBSCRIPTIONS] = () => problemResponse(401, 'INVALID_SESSION');
    answers['/api/auth/refresh'] = () => problemResponse(401, 'INVALID_SESSION');

    await renderScreen();

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(
      screen.getByText('La teva sessió ha caducat. Torna a iniciar sessió.'),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
  });
});

describe('ChatRoomsScreen pull to refresh', () => {
  it('asks again for the subscriptions and the rooms, and shows the new data', async () => {
    answers[SUBSCRIPTIONS] = () => jsonResponse([leonids]);
    await renderScreen();
    await screen.findByText('Leonids');
    answers[SUBSCRIPTIONS] = () => jsonResponse([leonids, geminids]);
    answers[ROOMS] = () => jsonResponse([roomOf(geminids, 'Nova', '2026-11-19T10:00:00Z')]);

    const list = screen.getByTestId('chat-rooms-list');
    await act(async () => {
      list.props.refreshControl.props.onRefresh();
    });

    expect(await screen.findByText('Laia: Nova')).toBeOnTheScreen();
    expect(requestsTo(SUBSCRIPTIONS)).toHaveLength(2);
    expect(requestsTo(ROOMS)).toHaveLength(2);
  });
});

describe('ChatRoomsScreen above the floating tab bar', () => {
  const TAB_BAR = 80;

  it('leaves the height of the bar free under the list', async () => {
    await renderScreen({ tabBarHeight: TAB_BAR });

    await screen.findByText('Leonids');
    const content = StyleSheet.flatten(
      screen.getByTestId('chat-rooms-list').props.contentContainerStyle,
    );
    expect(content.paddingBottom).toBe(TAB_BAR + spacing.md);
  });

  it('leaves the height of the bar free under the empty state', async () => {
    answers[SUBSCRIPTIONS] = () => jsonResponse([]);

    await renderScreen({ tabBarHeight: TAB_BAR });

    expect(await screen.findByTestId('chat-rooms-empty')).toHaveStyle({ paddingBottom: TAB_BAR });
  });

  it('leaves the height of the bar free under the error', async () => {
    answers[SUBSCRIPTIONS] = () => problemResponse(503, 'SESSION_UNAVAILABLE');

    await renderScreen({ tabBarHeight: TAB_BAR });

    expect(await screen.findByTestId('chat-rooms-status')).toHaveStyle({ paddingBottom: TAB_BAR });
  });

  it('leaves the height of the bar free under the spinner', async () => {
    fetchSpy.mockImplementation(() => pending.neverAnswered());

    await renderScreen({ tabBarHeight: TAB_BAR });

    expect(screen.getByTestId('chat-rooms-status')).toHaveStyle({ paddingBottom: TAB_BAR });
  });
});

describe('ChatRoomsScreen beside the notch', () => {
  // A phone in landscape: the cut-out takes room on the sides.
  const INSETS = { top: 0, left: 20, right: 24, bottom: 0 };

  it('keeps the empty state clear of the side insets, as the list is', async () => {
    answers[SUBSCRIPTIONS] = () => jsonResponse([]);

    await renderScreen({ insets: INSETS });

    expect(await screen.findByTestId('chat-rooms-empty')).toHaveStyle({
      paddingLeft: INSETS.left + spacing.md,
      paddingRight: INSETS.right + spacing.md,
    });
  });

  it('keeps the error clear of the side insets (the panel adds its own margin)', async () => {
    answers[SUBSCRIPTIONS] = () => problemResponse(503, 'SESSION_UNAVAILABLE');

    await renderScreen({ insets: INSETS });

    expect(await screen.findByTestId('chat-rooms-status')).toHaveStyle({
      paddingLeft: INSETS.left,
      paddingRight: INSETS.right,
    });
  });
});

describe('ChatRoomsScreen without a refresh button (TG-865)', () => {
  it('has no button to refresh nor to another list', async () => {
    await renderScreen();
    await screen.findByText('Leonids');

    expect(screen.queryByRole('button', { name: 'Actualitza' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Converses' })).toBeNull();
  });
});

describe('ChatRoomsScreen when a reload fails with the list on screen', () => {
  const DATABASE_DOWN =
    "El servei no està disponible ara mateix. Torna-ho a provar d'aquí a una estona.";

  async function reloadThatFails(code = 'DATABASE_UNAVAILABLE', status = 503) {
    await renderScreen();
    await screen.findByText('Leonids');
    answers[ROOMS] = () => problemResponse(status, code);
    await readAgain();
  }

  it('says so in an alert and keeps the list the person already had', async () => {
    await reloadThatFails();

    expect(await screen.findByRole('alert')).toHaveTextContent(DATABASE_DOWN);
    expect(screen.getByText('Leonids')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Torna-ho a provar' })).toBeOnTheScreen();
  });

  it('retries from the alert and takes it away when the reload works', async () => {
    await reloadThatFails();
    await screen.findByRole('alert');
    answers[ROOMS] = () => jsonResponse([roomOf(leonids, 'Ja torna', '2026-11-19T10:00:00Z')]);

    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    expect(await screen.findByText('Laia: Ja torna')).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers no retry when the error is final', async () => {
    await reloadThatFails('ACCOUNT_SUSPENDED', 403);

    expect(await screen.findByRole('alert')).toHaveTextContent('El teu compte està suspès.');
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
  });

  it('takes the alert away while the person tries again', async () => {
    await reloadThatFails();
    await screen.findByRole('alert');
    fetchSpy.mockImplementation(() => pending.neverAnswered());

    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(screen.getByText('Leonids')).toBeOnTheScreen();
  });

  it('is also shown over the empty state', async () => {
    answers[SUBSCRIPTIONS] = () => jsonResponse([]);
    await renderScreen();
    await screen.findByRole('button', { name: 'Explora els esdeveniments' });
    answers[SUBSCRIPTIONS] = () => problemResponse(403, 'ACCOUNT_SUSPENDED');

    await readAgain();

    expect(await screen.findByRole('alert')).toHaveTextContent('El teu compte està suspès.');
    expect(screen.getByRole('button', { name: 'Explora els esdeveniments' })).toBeOnTheScreen();
  });

  it('is announced on iOS, where the live region is not enough', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

    await reloadThatFails();

    await screen.findByRole('alert');
    expect(announce).toHaveBeenCalledWith(DATABASE_DOWN);
  });

  it('is left to the live region on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

    await reloadThatFails();

    await screen.findByRole('alert');
    expect(announce).not.toHaveBeenCalled();
  });
});

describe('ChatRoomsScreen empty state announcement', () => {
  const EMPTY =
    "Encara no t'has subscrit a cap esdeveniment. Subscriu-te'n a un per xerrar amb la comunitat.";

  beforeEach(() => {
    answers[SUBSCRIPTIONS] = () => jsonResponse([]);
  });

  it('is announced on iOS, as the loading errors are', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

    await renderScreen();

    await screen.findByText(EMPTY);
    expect(announce).toHaveBeenCalledWith(EMPTY);
  });

  it('is left to the live region on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

    await renderScreen();

    await screen.findByText(EMPTY);
    expect(announce).not.toHaveBeenCalled();
  });
});

describe('ChatRoomsScreen, the rooms of outings (TG-668)', () => {
  const OUTINGS = `/api/outings/${myOuting.id}`;
  const outingRoom = (text: string, sentAt: string) =>
    makeOutingRoom({
      id: 'room-outing',
      outing_id: myOuting.id,
      last_message: makeMessage(7, {
        text,
        sent_at: sentAt,
        author: { id: 'author-2', name: 'Pau' },
      }),
    });

  it('lists the room of an outing next to the events, newest message first', async () => {
    answers[SUBSCRIPTIONS] = () => jsonResponse([leonids]);
    answers[OUTINGS] = () => jsonResponse(myOuting);
    answers[ROOMS] = () =>
      jsonResponse([
        roomOf(leonids, 'Vell', '2026-11-17T10:00:00Z'),
        outingRoom('Porto te', '2026-11-19T10:00:00Z'),
      ]);

    await renderScreen();

    await screen.findByText('Perseides al Montsec');
    expect(screen.getByText('Pau: Porto te')).toBeOnTheScreen();
    expect(screen.getByText('Leonids')).toBeOnTheScreen();
    expect(roomIds()).toEqual([`chat-room-outing-${myOuting.id}`, `chat-room-${leonids.id}`]);
  });

  it('asks for the outing of each outing room, with the token, and never for the list', async () => {
    const otherPath = `/api/outings/${otherOuting.id}`;
    answers[OUTINGS] = () => jsonResponse(myOuting);
    answers[otherPath] = () => jsonResponse(otherOuting);
    answers[ROOMS] = () =>
      jsonResponse([
        outingRoom('Porto te', '2026-11-19T10:00:00Z'),
        makeOutingRoom({ id: 'room-other', outing_id: otherOuting.id }),
      ]);

    await renderScreen();

    expect(await screen.findByText('Perseides al Montsec')).toBeOnTheScreen();
    expect(await screen.findByText('Nit de Leonides')).toBeOnTheScreen();
    expect(requestsTo(OUTINGS)).toHaveLength(1);
    expect(requestsTo(OUTINGS)[0]?.headers.get('Authorization')).toBe('Bearer access-1');
    expect(requestsTo(otherPath)).toHaveLength(1);
    expect(requestsTo('/api/outings')).toHaveLength(0);
  });

  it('asks for no outing at all when there is no room of an outing', async () => {
    answers[ROOMS] = () => jsonResponse([roomOf(leonids, 'Hola', '2026-11-19T10:00:00Z')]);

    await renderScreen();

    await screen.findByText('Leonids');
    const outingRequests = fetchSpy.mock.calls
      .map(([input]) => new URL((input as Request).url).pathname)
      .filter((path) => path.startsWith('/api/outings'));
    expect(outingRequests).toEqual([]);
  });

  it('opens the room of the outing when its row is tapped', async () => {
    answers[OUTINGS] = () => jsonResponse(myOuting);
    answers[ROOMS] = () => jsonResponse([outingRoom('Porto te', '2026-11-19T10:00:00Z')]);
    await renderScreen();

    await fireEvent.press(await screen.findByTestId(`chat-room-outing-${myOuting.id}`));

    expect(mockRouter.push).toHaveBeenCalledWith(`/chat/outing/${myOuting.id}`);
  });

  it('still opens the room of an event as before', async () => {
    answers[ROOMS] = () => jsonResponse([roomOf(leonids, 'Hola', '2026-11-19T10:00:00Z')]);
    await renderScreen();

    await fireEvent.press(await screen.findByTestId(`chat-room-${leonids.id}`));

    expect(mockRouter.push).toHaveBeenCalledWith(`/chat/${leonids.id}`);
  });

  it('lists an outing room even when the person follows no event', async () => {
    answers[SUBSCRIPTIONS] = () => jsonResponse([]);
    answers[OUTINGS] = () => jsonResponse(myOuting);
    answers[ROOMS] = () => jsonResponse([outingRoom('Porto te', '2026-11-19T10:00:00Z')]);

    await renderScreen();

    expect(await screen.findByText('Perseides al Montsec')).toBeOnTheScreen();
    expect(screen.queryByTestId('chat-rooms-empty')).toBeNull();
  });

  it('keeps the list, with a generic title, when the outings cannot be read', async () => {
    answers[OUTINGS] = () => problemResponse(500, 'INTERNAL_ERROR');
    answers[ROOMS] = () => jsonResponse([outingRoom('Porto te', '2026-11-19T10:00:00Z')]);

    await renderScreen();

    expect(await screen.findByText('Xat de la sortida')).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('ChatRoomsScreen: updated on (TG-66, review de la PR #272)', () => {
  afterEach(async () => {
    await setConnection(true);
  });

  it('says offline when the rooms on screen were read', async () => {
    const clock = freezeUpdatedAt();
    await renderScreen();
    await screen.findByText('Leonids');
    clock.mockRestore();

    await setConnection(false);

    expect(screen.getByText(updatedAtText())).toBeOnTheScreen();
  });
});

const conversation = (overrides: Record<string, unknown> = {}) => ({
  conversation_id: 'c-laia',
  other_user_id: 'u-laia',
  other_display_name: 'Laia',
  other_avatar_url: null,
  last_message_preview: 'Ens veiem',
  last_message_at: '2026-11-18T10:00:00Z',
  last_message_sender_id: 'u-laia',
  last_message_hidden: false,
  last_message_moderation_status: 'approved',
  last_message_kind: 'text',
  unread_count: 0,
  blocked_by_me: false,
  created_at: '2026-11-17T10:00:00Z',
  ...overrides,
});

describe('ChatRoomsScreen, the private chats in the same list (TG-865)', () => {
  afterEach(async () => {
    await setConnection(true);
  });

  it('lists them among the group chats, newest message first, with the name of the other', async () => {
    answers[ROOMS] = () =>
      jsonResponse([
        roomOf(leonids, 'Nou', '2026-11-19T10:00:00Z'),
        roomOf(geminids, 'Vell', '2026-11-17T10:00:00Z'),
      ]);
    answers[CONVERSATIONS] = () => jsonResponse([conversation()]);

    await renderScreen();

    expect(await screen.findByText('Laia')).toBeOnTheScreen();
    expect(
      screen
        .getAllByRole('button')
        .map((node) => node.props.testID as string)
        .filter(Boolean),
    ).toEqual([
      `chat-room-${leonids.id}`,
      'direct-conversation-c-laia',
      `chat-room-${geminids.id}`,
    ]);
  });

  it('opens the private chat when its row is tapped', async () => {
    answers[CONVERSATIONS] = () => jsonResponse([conversation()]);
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('direct-conversation-c-laia'));

    expect(mockRouter.push).toHaveBeenCalledWith('/chat/direct/c-laia');
  });

  it('marks my own last message', async () => {
    answers[CONVERSATIONS] = () =>
      jsonResponse([conversation({ last_message_sender_id: mockUserProfile.id })]);

    await renderScreen();

    expect(await screen.findByText('Tu: Ens veiem')).toBeOnTheScreen();
  });

  it('lists a private chat even when the person follows no event', async () => {
    answers[SUBSCRIPTIONS] = () => jsonResponse([]);
    answers[CONVERSATIONS] = () => jsonResponse([conversation()]);

    await renderScreen();

    expect(await screen.findByText('Laia')).toBeOnTheScreen();
    expect(screen.queryByTestId('chat-rooms-empty')).toBeNull();
  });

  it('says how many private messages are unread in all', async () => {
    answers[CONVERSATIONS] = () =>
      jsonResponse([
        conversation({ unread_count: 2 }),
        conversation({ conversation_id: 'c-pau', other_display_name: 'Pau', unread_count: 3 }),
      ]);

    await renderScreen();

    expect(await screen.findByLabelText('5 missatges sense llegir')).toBeOnTheScreen();
  });

  it('waits for the private chats, so that the rows do not move under the finger', async () => {
    leaveUnanswered(CONVERSATIONS);

    await renderScreen();
    await waitFor(() => expect(requestsTo(ROOMS)).toHaveLength(1));

    expect(screen.getByLabelText('Carregant sales de xat')).toBeOnTheScreen();
    expect(screen.queryByText('Leonids')).toBeNull();
  });

  it('keeps the group chats, with an alert to try again, when the private ones fail', async () => {
    answers[CONVERSATIONS] = () => problemResponse(503, 'DATABASE_UNAVAILABLE');
    await renderScreen();
    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.getByText('Leonids')).toBeOnTheScreen();
    answers[CONVERSATIONS] = () => jsonResponse([conversation()]);

    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    expect(await screen.findByText('Laia')).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  // Review de la PR #318: while it is asked again a query without data has no error either.
  it.each([
    ['the private chats are', CONVERSATIONS],
    ['who is signed in is', ME],
  ])('keeps the group chats on screen while %s asked for again', async (_, path) => {
    answers[path] = () => problemResponse(503, 'DATABASE_UNAVAILABLE');
    await renderScreen();
    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    leaveUnanswered(path);

    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));
    // The alert goes away once it is being read again.
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());

    expect(screen.getByText('Leonids')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Carregant sales de xat')).toBeNull();
  });

  it('keeps the group chats on screen without connection, and while it comes back', async () => {
    await renderScreen();
    await screen.findByText('Leonids');
    await screen.unmount();
    client.removeQueries({ queryKey: directChatKeys.conversations });
    await setConnection(false);
    await renderScreen();
    expect(screen.getByText('Leonids')).toBeOnTheScreen();
    leaveUnanswered(CONVERSATIONS);

    await setConnection(true);
    // The alert goes away once they are being read again.
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());

    expect(screen.getByText('Leonids')).toBeOnTheScreen();
  });

  it('asks again who is signed in when that is what failed', async () => {
    answers[ME] = () => problemResponse(503, 'DATABASE_UNAVAILABLE');
    answers[CONVERSATIONS] = () => jsonResponse([conversation()]);
    await renderScreen();
    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.getByText('Leonids')).toBeOnTheScreen();
    answers[ME] = () => jsonResponse(mockUserProfile);

    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    expect(await screen.findByText('Laia')).toBeOnTheScreen();
  });

  it('reads the private chats too when the list is pulled', async () => {
    await renderScreen();
    await screen.findByText('Leonids');
    answers[CONVERSATIONS] = () => jsonResponse([conversation()]);

    await act(async () => {
      screen.getByTestId('chat-rooms-list').props.refreshControl.props.onRefresh();
    });

    expect(await screen.findByText('Laia')).toBeOnTheScreen();
    expect(requestsTo(ME)).toHaveLength(1);
  });
});

// Review de la PR #318: a connection closed for good does not open again by itself.
describe('ChatRoomsScreen when the live connection is closed (TG-865)', () => {
  const CLOSED = 'No hi ha connexió amb el xat.';
  const platform = Platform.OS;

  beforeEach(() => {
    mockSocket = { ...mockOpenSocket, status: 'closed', error: networkError() };
  });
  afterEach(() => {
    Platform.OS = platform;
  });

  it('says so over the list and opens it again from the button', async () => {
    await renderScreen();
    await screen.findByText('Leonids');
    expect(screen.getByText(CLOSED).props.accessibilityLiveRegion).toBe('polite');

    await fireEvent.press(screen.getByRole('button', { name: 'Reconnecta' }));

    expect(mockOpenSocket.reconnect).toHaveBeenCalledTimes(1);
  });

  it('says so over the empty state too, which cannot be pulled', async () => {
    answers[SUBSCRIPTIONS] = () => jsonResponse([]);

    await renderScreen();

    expect(await screen.findByTestId('chat-rooms-empty')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Reconnecta' })).toBeOnTheScreen();
  });

  it('is announced on iOS, where the live region is not enough', async () => {
    Platform.OS = 'ios';
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

    await renderScreen();

    await waitFor(() => expect(announce).toHaveBeenCalledWith(CLOSED));
  });

  it.each(['open', 'connecting', 'reconnecting'] as const)(
    'says nothing while it is %s',
    async (status) => {
      mockSocket = { ...mockOpenSocket, status, error: networkError() };

      await renderScreen();
      await screen.findByText('Leonids');

      expect(screen.queryByText(CLOSED)).toBeNull();
    },
  );

  // The socket is `closed`, without an error, until its first consumer opens it.
  it('says nothing when the connection has not been opened yet', async () => {
    mockSocket = { ...mockOpenSocket, status: 'closed' };

    await renderScreen();
    await screen.findByText('Leonids');

    expect(screen.queryByText(CLOSED)).toBeNull();
  });
});
