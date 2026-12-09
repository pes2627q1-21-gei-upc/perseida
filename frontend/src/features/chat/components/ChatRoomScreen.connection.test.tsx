import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse } from '../../../../__mocks__/apod';
import { EVENT_ID, makeMessage, makeSubscribedEvent, PAU } from '../../../../__mocks__/chat';
import { spacing } from '../../../shared/theme';
import { saveTokens } from '../../auth/tokenStorage';
import type { ChatMessage } from '../api/chat';
import { buildChatItems } from '../chatItems';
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

// The live room has its own tests: here it is a store the test sets, and the screen re-renders
// when it changes, as it would with the real hook.
const mockStore = {
  live: undefined as unknown as RoomLive,
  listeners: new Set<() => void>(),
};
jest.mock('../hooks/useRoomLive', () => {
  const { useSyncExternalStore } = jest.requireActual<typeof import('react')>('react');
  const subscribe = (listener: () => void) => {
    mockStore.listeners.add(listener);
    return () => mockStore.listeners.delete(listener);
  };
  return {
    useRoomLive: jest.fn(() => useSyncExternalStore(subscribe, () => mockStore.live)),
  };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};
const REVOKED_TEXT =
  "Ja no formes part d'aquest xat. Subscriu-te a l'esdeveniment per tornar-hi a escriure.";

let client: QueryClient;

function live(overrides: Partial<RoomLive> = {}): RoomLive {
  return {
    items: [],
    isLoading: false,
    error: null,
    revoked: false,
    status: 'open',
    reconnect: jest.fn(),
    send: jest.fn(async () => undefined),
    retry: jest.fn(async () => undefined),
    discard: jest.fn(),
    dataUpdatedAt: 0,
    hasMore: false,
    isFetchingMore: false,
    loadOlder: jest.fn(),
    reload: jest.fn(),
    ...overrides,
  };
}

async function setLive(overrides: Partial<RoomLive>) {
  await act(async () => {
    mockStore.live = { ...mockStore.live, ...overrides };
    mockStore.listeners.forEach((listener) => listener());
  });
}

async function renderScreen(overrides: Partial<RoomLive> = {}) {
  mockStore.live = live(overrides);
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>
        <ChatRoomScreen eventId={EVENT_ID} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  mockStore.listeners.clear();
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () =>
      jsonResponse([makeSubscribedEvent(1, { id: EVENT_ID, title: 'Leonids' })]),
    );
});

afterEach(() => {
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('ChatRoomScreen: connection lost for good (TG-469, US TG-64 criteri 15)', () => {
  it('offers to reconnect when the connection is closed', async () => {
    const reconnect = jest.fn();
    await renderScreen({ status: 'closed', reconnect });

    await fireEvent.press(screen.getByRole('button', { name: 'Reconnecta' }));

    expect(reconnect).toHaveBeenCalledTimes(1);
  });

  it.each(['open', 'connecting', 'reconnecting'] as const)(
    'does not offer to reconnect while %s',
    async (status) => {
      await renderScreen({ status });

      expect(screen.queryByRole('button', { name: 'Reconnecta' })).toBeNull();
    },
  );

  // TG-792 (D2, WCAG 4.1.3): the composer no longer says why the message waits, so the notice
  // announces the reconnection politely for screen readers.
  it('announces the reconnecting notice politely (WCAG 4.1.3)', async () => {
    await renderScreen({ status: 'reconnecting' });

    const notice = screen.getByText('Reconnectant…');
    expect(notice).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(notice).not.toHaveProp('importantForAccessibility', 'no');
  });

  // TG-66 criteri 8 (review de la PR #250): iOS ignores the live region.
  it('reads out the reconnecting notice on iOS (WCAG 4.1.3)', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderScreen();

    await setLive({ status: 'reconnecting' });

    expect(announce).toHaveBeenCalledWith('Reconnectant…');
  });

  it('shows no connection notice in a room the person was taken out of', async () => {
    await renderScreen({ status: 'closed', revoked: true });

    expect(screen.queryByRole('button', { name: 'Reconnecta' })).toBeNull();
    expect(screen.queryByText('Reconnectant…')).toBeNull();
  });
});

describe('ChatRoomScreen: while the history loads (TG-469)', () => {
  it('already shows the composer, which cannot send yet', async () => {
    await renderScreen({ isLoading: true });

    await fireEvent.changeText(screen.getByLabelText('Escriu un missatge'), 'Hola');

    expect(screen.getByRole('button', { name: 'Envia' })).toBeDisabled();
  });
});

describe('ChatRoomScreen: taken out, for screen readers (TG-469, WCAG 4.1.3)', () => {
  it('reads out the explanation when the person is taken out of an open room', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderScreen();

    await setLive({ revoked: true });

    expect(screen.getByText(REVOKED_TEXT)).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(announce).toHaveBeenCalledWith(REVOKED_TEXT);
  });

  it('does not read out the invitation of an empty room', async () => {
    await renderScreen();

    expect(
      screen.getByText('Encara no hi ha missatges. Sigues la primera persona a escriure!'),
    ).toHaveProp('accessibilityLiveRegion', 'none');
  });
});

// The notice floats under the bar, so it covers whatever is under it: the list starts below it
// while it is there (a real browser showed it over the first day separator).
describe('ChatRoomScreen: the list starts under the connection notice (TG-469)', () => {
  const BAR_BOTTOM = 91;
  const NOTICE_HEIGHT = 32;
  const history = () =>
    buildChatItems({
      messages: [makeMessage(1, { author: PAU, text: 'Hola a tothom' })] as ChatMessage[],
      myUserId: 'me',
      pending: [],
    });

  /** Jest has no layout: the bar and the notice report theirs as a device would. */
  async function lay(target: ReturnType<typeof screen.getByTestId>, y: number, height: number) {
    await act(async () => {
      await fireEvent(target, 'layout', {
        nativeEvent: { layout: { x: 0, y, width: 390, height } },
      });
    });
  }
  /** The top of the list is the bottom padding of the inverted one. */
  function listTop() {
    const style = screen.getByTestId('chat-messages-list').props.contentContainerStyle;
    return StyleSheet.flatten(style).paddingBottom;
  }

  it('is the bar plus a gap when there is no notice', async () => {
    await renderScreen({ items: history() });
    await lay(screen.getByTestId('chat-room-top-bar'), 47, BAR_BOTTOM - 47);

    expect(listTop()).toBe(BAR_BOTTOM + spacing.sm);
  });

  it.each(['reconnecting', 'closed'] as const)(
    'grows by the height of the notice and a gap while %s, and goes back once connected',
    async (status) => {
      await renderScreen({ items: history(), status: 'open' });
      await lay(screen.getByTestId('chat-room-top-bar'), 47, BAR_BOTTOM - 47);

      await setLive({ status });
      const notice =
        status === 'reconnecting'
          ? screen.getByText('Reconnectant…')
          : screen.getByRole('button', { name: 'Reconnecta' });
      await lay(notice, BAR_BOTTOM + spacing.sm, NOTICE_HEIGHT);

      expect(listTop()).toBe(BAR_BOTTOM + spacing.sm + NOTICE_HEIGHT + spacing.sm);

      await setLive({ status: 'open' });

      expect(listTop()).toBe(BAR_BOTTOM + spacing.sm);
    },
  );

  it('does not grow while merely connecting, when there is no notice', async () => {
    await renderScreen({ items: history(), status: 'connecting' });
    await lay(screen.getByTestId('chat-room-top-bar'), 47, BAR_BOTTOM - 47);

    expect(listTop()).toBe(BAR_BOTTOM + spacing.sm);
  });
});

describe('ChatRoomScreen: the loading and empty states start under the connection notice (TG-469)', () => {
  const BAR_BOTTOM = 91;
  const NOTICE_HEIGHT = 32;
  const EMPTY = 'Encara no hi ha missatges. Sigues la primera persona a escriure!';

  async function lay(target: ReturnType<typeof screen.getByTestId>, y: number, height: number) {
    await act(async () => {
      await fireEvent(target, 'layout', {
        nativeEvent: { layout: { x: 0, y, width: 390, height } },
      });
    });
  }
  type Element = ReturnType<typeof screen.getByTestId>;
  /** Where the state starts: the top padding of the nearest box around it that has one. */
  function topOf(element: Element) {
    let node: typeof element | null = element;
    while (node) {
      const paddingTop = StyleSheet.flatten(node.props.style)?.paddingTop;
      if (paddingTop !== undefined) return paddingTop;
      node = node.parent;
    }
    return undefined;
  }
  const states: Record<'loading' | 'empty', { live: Partial<RoomLive>; find: () => Element }> = {
    loading: {
      live: { isLoading: true },
      find: () => screen.getByLabelText('Carregant missatges'),
    },
    empty: { live: { items: [] }, find: () => screen.getByText(EMPTY) },
  };

  it.each(['loading', 'empty'] as const)(
    'the %s state starts under the bar when there is no notice',
    async (state) => {
      await renderScreen({ ...states[state].live, status: 'open' });
      await lay(screen.getByTestId('chat-room-top-bar'), 47, BAR_BOTTOM - 47);

      expect(topOf(states[state].find())).toBe(BAR_BOTTOM);
    },
  );

  it.each([
    ['loading', 'reconnecting'],
    ['loading', 'closed'],
    ['empty', 'reconnecting'],
    ['empty', 'closed'],
  ] as const)(
    'the %s state moves below the notice while %s, and back once connected',
    async (state, status) => {
      await renderScreen({ ...states[state].live, status: 'open' });
      await lay(screen.getByTestId('chat-room-top-bar'), 47, BAR_BOTTOM - 47);

      await setLive({ status });
      const notice =
        status === 'reconnecting'
          ? screen.getByText('Reconnectant…')
          : screen.getByRole('button', { name: 'Reconnecta' });
      await lay(notice, BAR_BOTTOM + spacing.sm, NOTICE_HEIGHT);

      expect(topOf(states[state].find())).toBe(
        BAR_BOTTOM + spacing.sm + NOTICE_HEIGHT + spacing.sm,
      );

      await setLive({ status: 'open' });

      expect(topOf(states[state].find())).toBe(BAR_BOTTOM);
    },
  );
});
