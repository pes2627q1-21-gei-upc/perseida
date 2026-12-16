import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import {
  EVENT_ID,
  makeMessage,
  makePage,
  makeRoom,
  makeSubscribedEvent,
  PAU,
} from '../../../../__mocks__/chat';
import { mockUserProfile } from '../../../../__mocks__/profile';
import { AppError } from '../../../shared/errors';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { saveTokens } from '../../auth/tokenStorage';
import type { ChatSocketHandlers, SentChatMessage } from '../hooks/useChatSocket';
import { ChatRoomScreen } from './ChatRoomScreen';

// TG-792: the send goes through the outbox, whose executor calls the socket client. The socket
// is faked here: `mockSocket.send` answers with the ack the server would send.
import { wipeOfflineDb } from '../../../shared/offline/db';
jest.mock('../../../shared/realtime/socketClient', () => ({
  ...jest.requireActual('../../../shared/realtime/socketClient'),
  send: async (frame: { type: string }) => ({
    type: frame.type,
    payload: await mockSocket.send(frame),
  }),
  getSocketState: () => ({ status: mockSocket.status, error: null }),
  subscribeToSocketState: () => () => undefined,
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    canGoBack: () => true,
    push: jest.fn(),
    replace: jest.fn(),
  }),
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

// The real live room (useRoomLive) over a fake connection that, like useChatSocket, joins
// `chat:event:<eventId>` when it mounts or gets a new join attempt, and leaves it before joining
// again or when it unmounts. The test counts the joins. (Review of PR D: the room joins again
// through the join attempt of useChatSocket, no longer by mounting the whole screen again, so
// the fake follows the attempt too.)
const mockSocket = {
  status: 'open' as 'connecting' | 'open' | 'reconnecting' | 'closed',
  joins: [] as string[],
  leaves: [] as string[],
  handlers: undefined as ChatSocketHandlers | undefined,
  send: jest.fn<Promise<SentChatMessage>, [unknown]>(),
};
jest.mock('../hooks/useChatSocket', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useChatSocket: (room: string, handlers: ChatSocketHandlers, joinAttempt = 0) => {
      mockSocket.handlers = handlers;
      useEffect(() => {
        mockSocket.joins.push(room);
        return () => {
          mockSocket.leaves.push(room);
        };
      }, [room, joinAttempt]);
      return {
        status: 'open',
        error: null,
        reconnect: jest.fn(),
      };
    },
  };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};
const ROOM = `chat:event:${EVENT_ID}`;

let client: QueryClient;

async function settle() {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

beforeEach(async () => {
  // TG-792: the outbox starts empty.
  await wipeOfflineDb();
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: Infinity } } });
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  mockSocket.joins = [];
  mockSocket.leaves = [];
  mockSocket.handlers = undefined;
  mockSocket.send.mockReset();
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const key = `${request.method} ${new URL(request.url).pathname}`;
    if (key === 'GET /api/me/subscriptions') {
      return jsonResponse([makeSubscribedEvent(1, { id: EVENT_ID, title: 'Leonids' })]);
    }
    if (key === `PUT /api/events/${EVENT_ID}/chat/room`) return jsonResponse(makeRoom());
    if (key === `GET /api/events/${EVENT_ID}/chat/messages`) {
      return jsonResponse(makePage([makeMessage(1, { author: PAU, text: 'Bona nit' })]));
    }
    return problemResponse(404, 'NOT_FOUND');
  });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

async function renderScreen() {
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>
        <ChatRoomScreen eventId={EVENT_ID} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

/** TG-792: lets the outbox wait out its backoff (at most 1 s and 2 s) under fake timers. */
async function advancePastBackoff() {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(10_000);
  });
}

/** The client ids of every frame the socket was asked to send, in order. */
function sentClientIds(): string[] {
  return mockSocket.send.mock.calls.map(([frame]) => {
    return (frame as { payload: { client_message_id: string } }).payload.client_message_id;
  });
}

/** TG-792: the chat executors, registered outside React as the app does at start. */
function registerChatOutbox() {
  jest.requireActual<{ registerChatExecutors: () => void }>('../outbox').registerChatExecutors();
}

describe('ChatRoomScreen: joining the live room again (TG-469, US TG-64 criteri 15)', () => {
  it('retrying after a refused join joins the live room of the event again', async () => {
    await renderScreen();
    expect(await screen.findByText('Bona nit')).toBeOnTheScreen();
    expect(mockSocket.joins).toEqual([ROOM]);

    await act(async () =>
      mockSocket.handlers?.onError?.(
        new AppError({ kind: 'http', code: 'PUBSUB_UNAVAILABLE', status: 503, retryable: true }),
      ),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));
    await settle();

    expect(mockSocket.leaves).toEqual([ROOM]);
    expect(mockSocket.joins).toEqual([ROOM, ROOM]);
    expect(await screen.findByText('Bona nit')).toBeOnTheScreen();
  });

  it('keeps the messages that did not go through after the retry', async () => {
    jest.useFakeTimers();
    try {
      registerChatOutbox();
      mockSocket.send.mockRejectedValue(
        new AppError({ kind: 'http', code: 'RATE_LIMITED', status: 429, retryable: true }),
      );
      await renderScreen();
      expect(await screen.findByText('Bona nit')).toBeOnTheScreen();
      await fireEvent.changeText(screen.getByLabelText('Escriu un missatge'), 'No ha anat');
      await fireEvent.press(screen.getByRole('button', { name: 'Envia' }));
      // TG-792: a 429 is retryable, so the outbox waits (at most 1 s and then 2 s) and sends it
      // again with the same client id, until its three attempts are spent. Then it is failed.
      await advancePastBackoff();

      expect(mockSocket.send).toHaveBeenCalledTimes(3);
      const ids = sentClientIds();
      expect(ids).toHaveLength(3);
      expect(new Set(ids).size).toBe(1);
      expect(screen.getByText('No ha anat')).toBeOnTheScreen();
      expect(
        screen.getByText('Hi ha molta activitat ara mateix. Espera una mica i torna-ho a provar.'),
      ).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Reintenta' })).toBeOnTheScreen();

      await act(async () =>
        mockSocket.handlers?.onError?.(
          new AppError({ kind: 'http', code: 'PUBSUB_UNAVAILABLE', status: 503, retryable: true }),
        ),
      );
      await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));
      await advancePastBackoff();

      expect(screen.getByText('No ha anat')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Reintenta' })).toBeOnTheScreen();
      expect(mockSocket.send).toHaveBeenCalledTimes(3);
    } finally {
      jest.useRealTimers();
    }
  });

  it('asks for the room again on the retry, as well as joining it', async () => {
    await renderScreen();
    expect(await screen.findByText('Bona nit')).toBeOnTheScreen();
    const puts = () =>
      jest
        .mocked(globalThis.fetch)
        .mock.calls.filter(([input]) => (input as Request).method === 'PUT').length;
    const before = puts();

    await act(async () =>
      mockSocket.handlers?.onError?.(
        new AppError({ kind: 'http', code: 'PUBSUB_UNAVAILABLE', status: 503, retryable: true }),
      ),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));
    await settle();

    expect(puts()).toBe(before + 1);
  });
});
