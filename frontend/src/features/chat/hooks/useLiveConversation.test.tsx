import {
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import * as Crypto from 'expo-crypto';
import type { ReactNode } from 'react';

import { makeMessage, makePage, makeRoom, PAU } from '../../../../__mocks__/chat';
import { mockUserProfile } from '../../../../__mocks__/profile';
import { AppError } from '../../../shared/errors';
import { wipeOfflineDb } from '../../../shared/offline/db';
import type { ServerFrame, SocketStatus } from '../../../shared/realtime';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { clearSession } from '../../auth/session';
import type { ChatHistory, ChatRoom } from '../api/chat';
import { addMessage, type ChatHistoryData } from '../chatCache';
import type { ChatListItem } from '../chatItems';
import type { ChatSocketHandlers } from './useChatSocket';
import {
  type LiveConversationSource,
  type LiveTransport,
  useLiveConversation,
} from './useLiveConversation';

// TG-792 (PR 4): the send goes through the outbox and its executor, which talk to the socket client.
// The socket is faked here (its state and its `send`); the engine and the executors are the real ones.
type Listener = () => void;

const mockSocket = {
  status: 'open' as SocketStatus,
  send: jest.fn<Promise<ServerFrame>, [unknown]>(),
  listeners: new Set<Listener>(),
  handlers: undefined as ChatSocketHandlers | undefined,
  targets: [] as string[],
  attempts: [] as number[],
  reconnect: jest.fn(),
};

jest.mock('../../../shared/realtime/socketClient', () => ({
  ...jest.requireActual('../../../shared/realtime/socketClient'),
  send: (frame: unknown) => mockSocket.send(frame),
  getSocketState: () => ({ status: mockSocket.status, error: null }),
  subscribeToSocketState: (listener: Listener) => {
    mockSocket.listeners.add(listener);
    return () => {
      mockSocket.listeners.delete(listener);
    };
  },
}));

jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(),
  getItemAsync: jest.fn(async () => null),
  deleteItemAsync: jest.fn(),
}));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));
jest.mock('../../auth/session', () => ({ clearSession: jest.fn(async () => undefined) }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Error: 'error' },
}));

/** A transport as the direct chat will plug in: nothing here knows about `useChatSocket`. */
function useFakeTransport(
  handlers: ChatSocketHandlers,
  joinAttempt: number,
  target: string,
): LiveTransport {
  mockSocket.targets.push(target);
  mockSocket.attempts.push(joinAttempt);
  mockSocket.handlers = handlers;
  // Sends do not go through the transport (TG-792): it only listens and reports its status.
  return { status: mockSocket.status, reconnect: mockSocket.reconnect } as unknown as LiveTransport;
}

const ME = mockUserProfile;
const TARGET = 'chat:event:e-1';
const HISTORY_KEY = ['dm', 'messages', 'c-1'] as const;
const ACK_AT = '2026-11-18T21:05:00Z';

const ackFrame = (id: string): ServerFrame => ({
  type: 'message',
  payload: { id, sent_at: ACK_AT },
});
const frameOf = (clientMessageId: string, text = 'Hola') => ({
  type: 'message',
  room: TARGET,
  payload: { text, client_message_id: clientMessageId },
});
const dmFrameOf = (clientMessageId: string, text = 'Hola') => ({
  type: 'dm.send',
  payload: { conversation_id: 'c-9', text, client_message_id: clientMessageId },
});

function appError(init: { code: string; status?: number; retryable: boolean }): AppError {
  return new AppError({ kind: 'http', ...init });
}

let client: QueryClient;
let fetchHistory: jest.Mock<Promise<ChatHistory>, []>;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** A consumer of the core as the direct chat will be: its own queries, room and filters. */
function useConsumer() {
  const room = useQuery<ChatRoom, AppError>({
    queryKey: ['dm', 'conversation', 'c-1'],
    queryFn: async () => makeRoom({ id: 'conv-1' }) as ChatRoom,
  });
  const history = useInfiniteQuery<
    ChatHistory,
    AppError,
    ChatHistoryData,
    typeof HISTORY_KEY,
    string | undefined
  >({
    queryKey: HISTORY_KEY,
    queryFn: () => fetchHistory(),
    initialPageParam: undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: room.isSuccess,
  });
  // The outbox kind travels in the source (provisional, TG-792): a variable, not a literal.
  const source = {
    room,
    history,
    historyKey: HISTORY_KEY,
    useTransport: useFakeTransport,
    transportTarget: TARGET,
    outboxKind: 'chat.message' as const,
  };
  return useLiveConversation(source as LiveConversationSource);
}

async function mount() {
  const hook = await renderHook(useConsumer, { wrapper });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  return hook;
}

const ids = (items: ChatListItem[]) =>
  items.flatMap((item) => (item.kind === 'message' ? [item.message.id] : []));
const pendingOf = (items: ChatListItem[]) => items.filter((item) => item.kind === 'pending');

beforeEach(async () => {
  await wipeOfflineDb();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  client.setQueryData(currentUserKeys.me(), ME);
  mockSocket.status = 'open';
  mockSocket.listeners.clear();
  mockSocket.send.mockReset().mockResolvedValue(ackFrame('ack-1'));
  mockSocket.targets = [];
  mockSocket.attempts = [];
  mockSocket.handlers = undefined;
  mockSocket.reconnect.mockReset();
  mockReplace.mockReset();
  jest.mocked(clearSession).mockClear();
  jest.mocked(Crypto.randomUUID).mockReset().mockReturnValue('uuid-1');
  fetchHistory = jest.fn(async () => makePage([makeMessage(2, { author: PAU })]) as ChatHistory);
});

afterEach(() => client.clear());

/** TG-792: the chat and direct executors, registered outside React as the app does at start. */
function registerOutboxExecutors() {
  jest.requireActual<{ registerChatExecutors: () => void }>('../outbox').registerChatExecutors();
  jest
    .requireActual<{ registerDirectChatExecutors: () => void }>('../../direct-chat/outbox')
    .registerDirectChatExecutors();
}

describe('useLiveConversation (TG-65): nucli genèric', () => {
  it('passa al transport l’objectiu que li donen i mostra l’històric injectat', async () => {
    const { result } = await mount();

    expect(new Set(mockSocket.targets)).toEqual(new Set([TARGET]));
    expect(ids(result.current.items)).toEqual([makeMessage(2).id]);
  });

  it('afegeix els missatges en directe a l’històric injectat', async () => {
    const { result } = await mount();

    await act(async () => mockSocket.handlers?.onMessage(makeMessage(3, { author: PAU })));

    expect(ids(result.current.items)).toEqual([makeMessage(3).id, makeMessage(2).id]);
    expect(client.getQueryData<ChatHistoryData>(HISTORY_KEY)?.pages[0]?.messages).toHaveLength(2);
  });

  it('en enviar envia la trama de la sala amb el text i la clau; un error retryable la reenvia amb la mateixa clau', async () => {
    registerOutboxExecutors();
    mockSocket.send.mockRejectedValueOnce(
      appError({ code: 'RATE_LIMITED', status: 429, retryable: true }),
    );
    const { result } = await mount();

    await act(async () => result.current.send('Hola'));

    await waitFor(() => expect(mockSocket.send).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(mockSocket.send).toHaveBeenNthCalledWith(1, frameOf('uuid-1'));
    expect(mockSocket.send).toHaveBeenNthCalledWith(2, frameOf('uuid-1'));
  });

  // TG-66 PR 4, exhaustion: a 429 that stays after the three attempts of the outbox leaves the
  // message failed with its code, and the socket is not asked for it a fourth time.
  it('un 429 que es manté després dels tres intents deixa el missatge fallit amb el seu codi, sense reenviament extra', async () => {
    registerOutboxExecutors();
    mockSocket.send.mockRejectedValue(
      appError({ code: 'RATE_LIMITED', status: 429, retryable: true }),
    );
    const { result } = await mount();
    jest.useFakeTimers();
    try {
      await act(async () => {
        result.current.send('Hola').catch(() => undefined);
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10_000);
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10 * 60_000);
      });

      expect(mockSocket.send.mock.calls).toEqual(
        Array.from({ length: 3 }, () => [frameOf('uuid-1')]),
      );
      expect(pendingOf(result.current.items)).toEqual([
        expect.objectContaining({
          clientMessageId: 'uuid-1',
          status: 'failed',
          error: { code: 'RATE_LIMITED', retryable: true },
        }),
      ]);
    } finally {
      jest.useRealTimers();
    }
  });

  // TG-792 (D3): a SEND_UNCERTAIN that runs out of attempts is not a failed bubble: the message may
  // be stored, so it stays sending and waits for the next drain (the socket back open).
  it('un SEND_UNCERTAIN esgotat no deixa la bombolla fallida: queda enviant, sense un quart enviament', async () => {
    registerOutboxExecutors();
    mockSocket.send.mockRejectedValue(appError({ code: 'SEND_UNCERTAIN', retryable: true }));
    const { result } = await mount();
    jest.useFakeTimers();
    try {
      await act(async () => {
        result.current.send('Hola').catch(() => undefined);
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10_000);
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10 * 60_000);
      });

      expect(mockSocket.send.mock.calls).toEqual(
        Array.from({ length: 3 }, () => [frameOf('uuid-1')]),
      );
      expect(pendingOf(result.current.items)).toEqual([
        expect.objectContaining({ clientMessageId: 'uuid-1', status: 'sending' }),
      ]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('el missatge confirmat porta l’id de la sala injectada', async () => {
    registerOutboxExecutors();
    const { result } = await mount();

    await act(async () => result.current.send('Hola'));

    await waitFor(() => {
      const sent = client
        .getQueryData<ChatHistoryData>(HISTORY_KEY)
        ?.pages[0]?.messages.find((m) => m.id === 'ack-1');
      expect(sent).toMatchObject({ room_id: 'conv-1', text: 'Hola' });
    });
  });

  it('TG-81 el missatge confirmat queda pendent de moderació', async () => {
    const { result } = await mount();

    await act(async () => result.current.send('Hola'));

    const sent = client
      .getQueryData<ChatHistoryData>(HISTORY_KEY)
      ?.pages[0]?.messages.find((m) => m.id === 'ack-1');
    expect(sent).toBeDefined();
    expect(sent?.moderation_status).toBe('pending');
  });

  it('exposa l’estat i la reconnexió del transport', async () => {
    mockSocket.status = 'reconnecting';
    const { result } = await mount();

    expect(result.current.status).toBe('reconnecting');
    result.current.reconnect();
    expect(mockSocket.reconnect).toHaveBeenCalledTimes(1);
  });

  it('un NOT_SUBSCRIBED torna a unir-se una vegada: el transport rep un intent nou', async () => {
    registerOutboxExecutors();
    mockSocket.send.mockRejectedValueOnce(appError({ code: 'NOT_SUBSCRIBED', retryable: true }));
    const { result } = await mount();
    expect(Math.max(...mockSocket.attempts)).toBe(0);

    await act(async () => result.current.send('Hola'));

    await waitFor(() => expect(Math.max(...mockSocket.attempts)).toBe(1));
  });

  describe('TG-656: compte suspesa o esborrada en enviar', () => {
    it.each(['ACCOUNT_SUSPENDED', 'ACCOUNT_DELETED'])(
      'un 403 %s deixa la bombolla failed, tanca la sessió i va a /login amb l’avís',
      async (code) => {
        registerOutboxExecutors();
        mockSocket.send.mockRejectedValueOnce(appError({ code, status: 403, retryable: false }));
        const { result } = await mount();

        await act(async () => result.current.send('Hola'));

        await waitFor(() => expect(clearSession).toHaveBeenCalledWith(client));
        expect(mockReplace).toHaveBeenCalledTimes(1);
        expect(mockReplace).toHaveBeenCalledWith({
          pathname: '/login',
          params: { notice: code },
        });
        expect(result.current.items).toContainEqual(
          expect.objectContaining({
            kind: 'pending',
            status: 'failed',
            error: expect.objectContaining({ code }) as unknown,
          }),
        );
      },
    );

    it.each([
      ['FORBIDDEN', 403],
      ['RATE_LIMITED', 429],
      ['VALIDATION_ERROR', 422],
    ])('un refús %s (%i) no tanca la sessió ni navega', async (code, status) => {
      registerOutboxExecutors();
      mockSocket.send.mockRejectedValueOnce(appError({ code, status, retryable: false }));
      const { result } = await mount();

      await act(async () => result.current.send('Hola'));

      await waitFor(() =>
        expect(pendingOf(result.current.items)).toEqual([
          expect.objectContaining({ status: 'failed' }),
        ]),
      );
      expect(clearSession).not.toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
    });

    it('un 5xx incert no tanca la sessió', async () => {
      registerOutboxExecutors();
      mockSocket.send.mockRejectedValueOnce(
        appError({ code: 'PUBSUB_UNAVAILABLE', status: 503, retryable: true }),
      );
      const { result } = await mount();

      await act(async () => result.current.send('Hola'));

      await waitFor(() => expect(mockSocket.send).toHaveBeenCalledTimes(2), { timeout: 3000 });
      expect(clearSession).not.toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
    });

    it('un ACCOUNT_SUSPENDED al reenviament automàtic també tanca la sessió', async () => {
      registerOutboxExecutors();
      mockSocket.send
        .mockRejectedValueOnce(appError({ code: 'RATE_LIMITED', status: 429, retryable: true }))
        .mockRejectedValueOnce(
          appError({ code: 'ACCOUNT_SUSPENDED', status: 403, retryable: false }),
        );
      const { result } = await mount();

      await act(async () => result.current.send('Hola'));

      await waitFor(() => expect(clearSession).toHaveBeenCalledTimes(1), { timeout: 3000 });
      expect(mockReplace).toHaveBeenCalledWith({
        pathname: '/login',
        params: { notice: 'ACCOUNT_SUSPENDED' },
      });
    });

    it('si clearSession rebutja, navega igualment a /login amb l’avís', async () => {
      registerOutboxExecutors();
      (clearSession as jest.Mock).mockRejectedValueOnce(new Error('secure-store caigut'));
      mockSocket.send.mockRejectedValueOnce(
        appError({ code: 'ACCOUNT_SUSPENDED', status: 403, retryable: false }),
      );
      const { result } = await mount();

      await act(async () => result.current.send('Hola'));

      await waitFor(() =>
        expect(mockReplace).toHaveBeenCalledWith({
          pathname: '/login',
          params: { notice: 'ACCOUNT_SUSPENDED' },
        }),
      );
    });

    it('dues bombolles refusades a la vegada tanquen la sessió i naveguen una sola vegada', async () => {
      registerOutboxExecutors();
      mockSocket.send
        .mockRejectedValueOnce(
          appError({ code: 'ACCOUNT_SUSPENDED', status: 403, retryable: false }),
        )
        .mockRejectedValueOnce(
          appError({ code: 'ACCOUNT_SUSPENDED', status: 403, retryable: false }),
        );
      const { result } = await mount();

      await act(async () => {
        await Promise.all([result.current.send('Hola'), result.current.send('Hola de nou')]);
      });

      await waitFor(() => expect(clearSession).toHaveBeenCalled());
      expect(clearSession).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledTimes(1);
    });

    it('primer tanca la sessió i després navega a /login', async () => {
      registerOutboxExecutors();
      const order: string[] = [];
      (clearSession as jest.Mock).mockImplementationOnce(async () => {
        order.push('clearSession');
      });
      mockReplace.mockImplementationOnce(() => {
        order.push('replace');
      });
      mockSocket.send.mockRejectedValueOnce(
        appError({ code: 'ACCOUNT_DELETED', status: 403, retryable: false }),
      );
      const { result } = await mount();

      await act(async () => result.current.send('Hola'));

      await waitFor(() => expect(order).toEqual(['clearSession', 'replace']));
    });
  });

  describe('sense sala pròpia (la conversa directa no en té)', () => {
    async function mountWithoutRoom() {
      const hook = await renderHook(
        () => {
          const history = useInfiniteQuery<
            ChatHistory,
            AppError,
            ChatHistoryData,
            typeof HISTORY_KEY,
            string | undefined
          >({
            queryKey: HISTORY_KEY,
            queryFn: () => fetchHistory(),
            initialPageParam: undefined,
            getNextPageParam: (last) => last.next_cursor ?? undefined,
          });
          // A direct chat sends with `dm.send` (TG-792): its outbox kind is `dm.message`.
          const source = {
            history,
            historyKey: HISTORY_KEY,
            useTransport: useFakeTransport,
            transportTarget: 'c-9',
            outboxKind: 'dm.message' as const,
          };
          return useLiveConversation(source as LiveConversationSource);
        },
        { wrapper },
      );
      await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
      return hook;
    }

    it('carrega l’històric i el missatge confirmat porta l’objectiu com a id de sala', async () => {
      registerOutboxExecutors();
      const { result } = await mountWithoutRoom();
      expect(ids(result.current.items)).toEqual([makeMessage(2).id]);

      await act(async () => result.current.send('Hola'));

      expect(mockSocket.send).toHaveBeenCalledWith(dmFrameOf('uuid-1'));
      await waitFor(() => {
        const sent = client
          .getQueryData<ChatHistoryData>(HISTORY_KEY)
          ?.pages[0]?.messages.find((m) => m.id === 'ack-1');
        expect(sent).toMatchObject({ room_id: 'c-9', text: 'Hola' });
      });
    });
  });
});

describe('tg81 moderation status (TG-81): what the author sees of her own message', () => {
  const statusIn = (items: ChatListItem[], id: string) =>
    items.flatMap((item) =>
      item.kind === 'message' && item.message.id === id ? [item.message.moderation_status] : [],
    );
  const cachedStatus = (id: string) =>
    client
      .getQueryData<ChatHistoryData>(HISTORY_KEY)
      ?.pages.flatMap((page) => page.messages)
      .filter((message) => message.id === id)
      .map((message) => message.moderation_status);

  /** Sends «Hola» and the server acknowledges it with `status` (``undefined``: none). */
  async function sendAcknowledgedAs(status: unknown) {
    registerOutboxExecutors();
    mockSocket.send.mockResolvedValueOnce({
      type: 'message',
      payload: {
        id: 'ack-1',
        sent_at: ACK_AT,
        ...(status === undefined ? {} : { moderation_status: status }),
      },
    });
    const hook = await mount();
    await act(async () => hook.result.current.send('Hola'));
    // The outbox confirms it afterwards (TG-792): the bubble is the confirmed message.
    await waitFor(() => expect(statusIn(hook.result.current.items, 'ack-1')).toHaveLength(1));
    return hook;
  }

  it.each([
    ['without moderation_status', undefined],
    ['with an unknown moderation_status', 'rejected'],
  ])('tg81 moderation status: an ack %s gives a pending message', async (_case, status) => {
    const { result } = await sendAcknowledgedAs(status);

    expect(statusIn(result.current.items, 'ack-1')).toEqual(['pending']);
  });

  it('tg81 moderation status: the confirmed message takes the status of the ack (in_review on a retry)', async () => {
    const { result } = await sendAcknowledgedAs('in_review');

    expect(statusIn(result.current.items, 'ack-1')).toEqual(['in_review']);
    expect(cachedStatus('ack-1')).toEqual(['in_review']);
  });

  it('tg81 moderation status: the approved broadcast with the same id moves it from pending to approved, once', async () => {
    const { result } = await sendAcknowledgedAs('pending');
    const mine = result.current.items.find(
      (item) => item.kind === 'message' && item.message.id === 'ack-1',
    );
    expect(statusIn(result.current.items, 'ack-1')).toEqual(['pending']);

    await act(async () =>
      mockSocket.handlers?.onMessage({
        ...(mine?.kind === 'message' ? mine.message : makeMessage(9)),
        moderation_status: 'approved',
      }),
    );

    expect(statusIn(result.current.items, 'ack-1')).toEqual(['approved']);
    expect(cachedStatus('ack-1')).toEqual(['approved']);
    expect(ids(result.current.items)).toEqual(['ack-1', makeMessage(2).id]);
  });

  it.each(['chat_message', 'direct_message'] as const)(
    'tg81 moderation status: a moderation.status (%s) of my message gives it the new status',
    async (contentType) => {
      const { result } = await sendAcknowledgedAs('pending');

      await act(async () =>
        mockSocket.handlers?.onModerationStatus?.({
          content_type: contentType,
          content_id: 'ack-1',
          moderation_status: 'in_review',
        }),
      );

      expect(statusIn(result.current.items, 'ack-1')).toEqual(['in_review']);
      expect(cachedStatus('ack-1')).toEqual(['in_review']);
      expect(ids(result.current.items)).toEqual(['ack-1', makeMessage(2).id]);
    },
  );

  it('tg81 moderation status: a moderation.status of a message of the history gives it the new status', async () => {
    fetchHistory = jest.fn(
      async () => makePage([makeMessage(2, { moderation_status: 'pending' })]) as ChatHistory,
    );
    const { result } = await mount();

    await act(async () =>
      mockSocket.handlers?.onModerationStatus?.({
        content_type: 'chat_message',
        content_id: makeMessage(2).id,
        moderation_status: 'approved',
      }),
    );

    expect(statusIn(result.current.items, makeMessage(2).id)).toEqual(['approved']);
    expect(cachedStatus(makeMessage(2).id)).toEqual(['approved']);
  });

  it.each([
    ['a post with the id of my message', 'post', 'ack-1'],
    ['an id it does not have', 'chat_message', 'unknown-id'],
  ] as const)(
    'tg81 moderation status: %s changes nothing',
    async (_case, contentType, contentId) => {
      const { result } = await sendAcknowledgedAs('pending');
      const cached = client.getQueryData<ChatHistoryData>(HISTORY_KEY);
      const items = result.current.items;

      await act(async () =>
        mockSocket.handlers?.onModerationStatus?.({
          content_type: contentType,
          content_id: contentId,
          moderation_status: 'approved',
        }),
      );

      expect(statusIn(result.current.items, 'ack-1')).toEqual(['pending']);
      expect(client.getQueryData<ChatHistoryData>(HISTORY_KEY)).toBe(cached);
      expect(result.current.items).toBe(items);
    },
  );

  // The socket is not typed (TG-81, review of #274): like the history (withStatusOf), a message
  // that arrives live takes no status the client does not know. A new one, here one of mine sent
  // from another device, is shown as approved: the only status that is broadcast.
  it.each([
    ['without a status', undefined],
    ['with an unknown status', 'rejected'],
    ['with a status that is not a string', 1],
  ])(
    'tg81 moderation status: a broadcast %s of a new message of mine shows no status it does not know',
    async (_case, status) => {
      const { result } = await mount();
      const mine = makeMessage(7, { author: { id: ME.id, name: ME.display_name } });

      await act(async () =>
        mockSocket.handlers?.onMessage({
          ...mine,
          moderation_status: status,
        } as unknown as Parameters<ChatSocketHandlers['onMessage']>[0]),
      );

      expect(statusIn(result.current.items, mine.id)).toEqual(['approved']);
    },
  );

  // A request of the history that read the database before the verdict answers after it (TG-81,
  // review of #274): a message only moves forward (pending, in_review, approved), so what it says
  // does not take back a verdict that already arrived.
  it.each([
    ['the approved broadcast', 'broadcast', 'pending', 'approved'],
    ['a moderation.status in_review', 'frame', 'pending', 'in_review'],
    ['a moderation.status approved', 'frame', 'pending', 'approved'],
    ['the approval, after in_review,', 'frame', 'in_review', 'approved'],
  ] as const)(
    'tg81 moderation status: an old answer of the history does not take back %s of my message',
    async (_case, how, before, verdict) => {
      const { result } = await sendAcknowledgedAs(before);
      const mine = result.current.items.find(
        (item) => item.kind === 'message' && item.message.id === 'ack-1',
      );
      const sent = mine?.kind === 'message' ? mine.message : makeMessage(9);
      // The answer was read before the verdict.
      let answer: (page: ChatHistory) => void = () => undefined;
      fetchHistory = jest.fn(
        () =>
          new Promise<ChatHistory>((resolve) => {
            answer = resolve;
          }),
      );
      await act(async () => mockSocket.handlers?.onJoined?.());
      await waitFor(() => expect(fetchHistory).toHaveBeenCalled());

      await act(async () => {
        if (how === 'broadcast') {
          mockSocket.handlers?.onMessage({ ...sent, moderation_status: verdict });
        } else {
          mockSocket.handlers?.onModerationStatus?.({
            content_type: 'chat_message',
            content_id: 'ack-1',
            moderation_status: verdict,
          });
        }
      });
      await act(async () =>
        answer(
          makePage([
            { ...sent, moderation_status: before },
            makeMessage(2, { author: PAU }),
          ]) as ChatHistory,
        ),
      );

      // The old answer is in the cache, with nothing more on its way.
      await waitFor(() => expect(client.isFetching({ queryKey: HISTORY_KEY })).toBe(0));
      await waitFor(() =>
        expect(
          client
            .getQueryData<ChatHistoryData>(HISTORY_KEY)
            ?.pages[0]?.messages.find((message) => message.id === 'ack-1')?.moderation_status,
        ).toBe(before),
      );
      // The hook renders with that cache after the observers are told.
      await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
      expect(statusIn(result.current.items, 'ack-1')).toEqual([verdict]);
    },
  );

  // The direct chat reads its first page again to mark it as read, outside the query: it is not
  // seen as fetching, and an old answer goes into the cache with `addMessage` (TG-81, review of
  // #274).
  it.each([
    ['pending', 'in_review'],
    ['pending', 'approved'],
    ['in_review', 'approved'],
  ] as const)(
    'tg81 moderation status: an old copy written into the cache does not take it back from %s after %s',
    async (before, verdict) => {
      const { result } = await sendAcknowledgedAs(before);
      const mine = result.current.items.find(
        (item) => item.kind === 'message' && item.message.id === 'ack-1',
      );
      const sent = mine?.kind === 'message' ? mine.message : makeMessage(9);
      await act(async () =>
        mockSocket.handlers?.onModerationStatus?.({
          content_type: 'direct_message',
          content_id: 'ack-1',
          moderation_status: verdict,
        }),
      );
      // The hook renders with the verdict in the cache before the old copy arrives.
      await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

      await act(async () => {
        client.setQueryData<ChatHistoryData>(HISTORY_KEY, (cached) =>
          addMessage(cached, { ...sent, moderation_status: before }),
        );
      });
      await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

      expect(cachedStatus('ack-1')).toEqual([before]);
      expect(statusIn(result.current.items, 'ack-1')).toEqual([verdict]);
    },
  );

  // Between frames the last one wins, even if it goes back (decision of the person responsible).
  it('tg81 moderation status: of two moderation.status frames the last one wins', async () => {
    const { result } = await sendAcknowledgedAs('pending');

    for (const status of ['approved', 'in_review'] as const) {
      await act(async () =>
        mockSocket.handlers?.onModerationStatus?.({
          content_type: 'chat_message',
          content_id: 'ack-1',
          moderation_status: status,
        }),
      );
      await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    }

    expect(statusIn(result.current.items, 'ack-1')).toEqual(['in_review']);
    expect(cachedStatus('ack-1')).toEqual(['in_review']);
  });

  it('tg81 moderation status: a newer answer of the history that has moved on is shown', async () => {
    const { result } = await sendAcknowledgedAs('pending');
    const mine = result.current.items.find(
      (item) => item.kind === 'message' && item.message.id === 'ack-1',
    );
    const sent = mine?.kind === 'message' ? mine.message : makeMessage(9);
    await act(async () =>
      mockSocket.handlers?.onModerationStatus?.({
        content_type: 'chat_message',
        content_id: 'ack-1',
        moderation_status: 'in_review',
      }),
    );
    // Later the review approves it and only a read of the history brings it.
    fetchHistory = jest.fn(
      async () => makePage([{ ...sent, moderation_status: 'approved' }]) as ChatHistory,
    );

    await act(async () => mockSocket.handlers?.onJoined?.());

    await waitFor(() => expect(statusIn(result.current.items, 'ack-1')).toEqual(['approved']));
  });
});
