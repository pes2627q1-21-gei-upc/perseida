import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { EVENT_ID, makeSubscribedEvent } from '../../../../__mocks__/chat';
import { myOuting } from '../../../../__mocks__/outings';
import { pendingResponses } from '../../../../__mocks__/pendingResponses';
import { saveTokens } from '../../auth/tokenStorage';
import { useRoomLive } from '../hooks/useRoomLive';
import { ChatRoomScreen } from './ChatRoomScreen';

type RoomLive = ReturnType<typeof useRoomLive>;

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

// The live room has its own tests: here it is whatever the test sets.
const mockLive = { current: undefined as unknown as RoomLive };
jest.mock('../hooks/useRoomLive', () => ({ useRoomLive: jest.fn(() => mockLive.current) }));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

function live(overrides: Partial<RoomLive> = {}): RoomLive {
  return {
    items: [],
    isLoading: false,
    error: null,
    revoked: false,
    status: 'open',
    send: jest.fn(async () => undefined),
    retry: jest.fn(),
    discard: jest.fn(),
    hasMore: false,
    isFetchingMore: false,
    loadOlder: jest.fn(),
    reload: jest.fn(),
    reconnect: jest.fn(),
    ...overrides,
  } as unknown as RoomLive;
}

let client: QueryClient;
let fetchSpy: jest.SpyInstance;
const pending = pendingResponses();

function requestedPaths() {
  return fetchSpy.mock.calls.map(([input]) => new URL((input as Request).url).pathname);
}

async function renderOuting() {
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>
        <ChatRoomScreen outingId={myOuting.id} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  mockLive.current = live();
  mockRouter.canGoBack.mockReturnValue(true);
  fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const { pathname } = new URL((input as Request).url);
    if (pathname === `/api/outings/${myOuting.id}`) return jsonResponse(myOuting);
    if (pathname === '/api/me/subscriptions')
      return jsonResponse([makeSubscribedEvent(1, { id: EVENT_ID })]);
    return pending.neverAnswered();
  });
});

afterEach(async () => {
  await pending.release();
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('ChatRoomScreen, the room of an outing (TG-668)', () => {
  it('opens the live room of its outing', async () => {
    await renderOuting();

    expect(useRoomLive).toHaveBeenCalledWith(myOuting.id, 'outing');
  });

  it('has the title of the outing as its header', async () => {
    await renderOuting();

    expect(await screen.findByRole('header', { name: myOuting.title })).toBeOnTheScreen();
    expect(requestedPaths()).toContain(`/api/outings/${myOuting.id}`);
  });

  it('has a general title while the outing is not known', async () => {
    fetchSpy.mockImplementation(async () => problemResponse(404, 'OUTING_NOT_FOUND'));

    await renderOuting();

    expect(await screen.findByRole('header', { name: 'Xat de la sortida' })).toBeOnTheScreen();
  });

  it('has the composer, as the room of an event', async () => {
    await renderOuting();

    expect(screen.getByLabelText('Escriu un missatge')).toBeOnTheScreen();
  });

  it('says the person left the outing, and how to come back, when she is taken out', async () => {
    mockLive.current = live({ revoked: true });

    await renderOuting();

    expect(
      screen.getByText(
        "Ja no formes part d'aquesta sortida. Apunta-t'hi per tornar a escriure en aquest xat.",
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByLabelText('Escriu un missatge')).toBeNull();
    expect(screen.queryByText(/Subscriu-te a l'esdeveniment/)).toBeNull();
  });

  it('goes back to the room list from the revoked card', async () => {
    mockLive.current = live({ revoked: true });
    await renderOuting();

    await fireEvent.press(screen.getByRole('button', { name: 'Torna a les sales' }));

    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('opens the room list when there is nothing to go back to (e.g. a link)', async () => {
    mockRouter.canGoBack.mockReturnValue(false);
    await renderOuting();

    await fireEvent.press(screen.getByRole('button', { name: 'Torna' }));

    expect(mockRouter.replace).toHaveBeenCalledWith('/chat');
  });

  it('does not read the outing when the room is the one of an event', async () => {
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <QueryClientProvider client={client}>
          <ChatRoomScreen eventId={EVENT_ID} />
        </QueryClientProvider>
      </SafeAreaProvider>,
    );

    expect(useRoomLive).toHaveBeenCalledWith(EVENT_ID, 'event');
    expect(requestedPaths().some((path) => path.startsWith('/api/outings'))).toBe(false);
  });
});
