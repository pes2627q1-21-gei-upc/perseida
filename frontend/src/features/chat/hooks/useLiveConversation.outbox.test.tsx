/**
 * TG-792 (PR 4 del xat, criteris H1 a H6, H8 i H9): `useLiveConversation` envia a través de la cua
 * persistent del motor. El socket es simula al mòdul `shared/realtime/socketClient` (estat, `send`
 * i canvis d'estat); el motor, la cua (SQLite del mock de Node) i l'executor de `chat.message` són
 * els reals. El disparador en obrir el socket és `useOutboxSync` (H1 el munta; H10 el prova a part).
 *
 * Provisional fins que el codi existeixi (vegeu outbox.test.ts): el transport ja no té `sendMessage`,
 * la font del hook porta `outboxKind`, i l'executor es registra amb `registerChatExecutors`.
 */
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
import { drain, enqueue } from '../../../shared/offline/outbox';
import { wipeOfflineDb } from '../../../shared/offline/db';
import { useOutboxSync } from '../../../shared/offline/useOutboxSync';
import type { ServerFrame, SocketStatus } from '../../../shared/realtime';
import { clearSession } from '../../auth/session';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import type { ChatHistory, ChatRoom } from '../api/chat';
import type { ChatHistoryData } from '../chatCache';
import type { ChatListItem } from '../chatItems';
import type { ChatSocketHandlers } from './useChatSocket';
import {
  type LiveConversationSource,
  type LiveTransport,
  useLiveConversation,
} from './useLiveConversation';

type Listener = () => void;

/** The socket of the app, as the outbox executors and the connection see it. */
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

/** The live channel of the room: it listens, and its send goes through the outbox (TG-792). */
function useFakeTransport(
  handlers: ChatSocketHandlers,
  joinAttempt: number,
  target: string,
): LiveTransport {
  mockSocket.targets.push(target);
  mockSocket.attempts.push(joinAttempt);
  mockSocket.handlers = handlers;
  return { status: mockSocket.status, reconnect: mockSocket.reconnect } as unknown as LiveTransport;
}

const ME = mockUserProfile;
const TARGET = 'chat:event:e-1';
const HISTORY_KEY = ['chat', 'messages', 'e-1'] as const;
const ROOM_KEY = ['chat', 'room', 'e-1'] as const;
const ACK_AT = '2026-11-18T21:05:00Z';

const ackFrame = (id: string): ServerFrame => ({
  type: 'message',
  payload: { id, sent_at: ACK_AT },
});

/** The frame the executor must send for a message of the room with this clientMessageId. */
const frameOf = (clientMessageId: string, text = 'Hola') => ({
  type: 'message',
  room: TARGET,
  payload: { text, client_message_id: clientMessageId },
});

function appError(init: { code: string; status?: number; retryable: boolean }): AppError {
  return new AppError({ kind: 'http', ...init });
}

let client: QueryClient;
let fetchHistory: jest.Mock<Promise<ChatHistory>, []>;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** A consumer of the core as the room is: its room, its history and its live channel. */
function useConsumer() {
  const room = useQuery<ChatRoom, AppError>({
    queryKey: ROOM_KEY,
    queryFn: async () => makeRoom({ id: 'room-1' }) as ChatRoom,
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
  // The outbox kind travels in the source (provisional, TG-792): a variable, not a literal, so the
  // excess property is not checked before the type has it.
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

/** The same consumer on a screen that mounts the outbox sync, as the app layout does. */
function useSyncedConsumer() {
  useOutboxSync(ME.id);
  return useConsumer();
}

async function mount() {
  const hook = await renderHook(useConsumer, { wrapper });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  return hook;
}

async function mountSynced() {
  const hook = await renderHook(useSyncedConsumer, { wrapper });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  return hook;
}

/** The socket changes state: its listeners (the outbox sync) are told, as the client does. */
async function setSocket(status: SocketStatus) {
  mockSocket.status = status;
  await act(async () => mockSocket.listeners.forEach((listener) => listener()));
}

const pendingOf = (items: ChatListItem[]) => items.filter((item) => item.kind === 'pending');
const ids = (items: ChatListItem[]) =>
  items.flatMap((item) => (item.kind === 'message' ? [item.message.id] : []));

const ENQUEUED_TEXT = 'Des d’abans';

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
  mockReplace.mockReset();
  jest.mocked(clearSession).mockClear();
  jest.mocked(Crypto.randomUUID).mockReset().mockReturnValue('uuid-1');
  fetchHistory = jest.fn(async () => makePage([makeMessage(2, { author: PAU })]) as ChatHistory);
  // The executor of the chat is registered at the start of the app (outside React).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  (require('../outbox') as { registerChatExecutors: () => void }).registerChatExecutors();
});

afterEach(() => client.clear());

describe('useLiveConversation sends through the outbox (TG-792, PR 4)', () => {
  it('H1 offline, send makes a sending bubble from the queue; when the socket opens the drain sends the frame with the same client_message_id, and the ack adds the message and removes the bubble', async () => {
    mockSocket.status = 'connecting';
    const { result } = await mountSynced();

    await act(async () => {
      await result.current.send('Hola');
    });

    expect(pendingOf(result.current.items)).toEqual([
      expect.objectContaining({ clientMessageId: 'uuid-1', status: 'sending', text: 'Hola' }),
    ]);
    expect(mockSocket.send).not.toHaveBeenCalled();

    await setSocket('open');

    expect(mockSocket.send).toHaveBeenCalledTimes(1);
    expect(mockSocket.send).toHaveBeenCalledWith(frameOf('uuid-1'));
    await waitFor(() => expect(pendingOf(result.current.items)).toEqual([]));
    expect(ids(result.current.items)).toContain('ack-1');
  });

  it('H2 a message queued before the screen was mounted (a restart) is a sending bubble on mount, with no React state before', async () => {
    mockSocket.status = 'connecting';
    await enqueue(ME.id, {
      kind: 'chat.message',
      resourceKey: TARGET,
      payload: { target: TARGET, text: ENQUEUED_TEXT },
      idempotencyKey: 'cid-9',
    });

    const { result } = await mount();

    expect(pendingOf(result.current.items)).toEqual([
      expect.objectContaining({ clientMessageId: 'cid-9', status: 'sending', text: ENQUEUED_TEXT }),
    ]);
  });

  it('H3 a lost ack (SEND_UNCERTAIN) is sent again by the outbox with the SAME client_message_id, and the history does not duplicate the message', async () => {
    mockSocket.send
      .mockRejectedValueOnce(appError({ code: 'SEND_UNCERTAIN', retryable: true }))
      .mockResolvedValueOnce(ackFrame('ack-3'));
    const { result } = await mount();

    await act(async () => {
      await result.current.send('Hola');
    });

    await waitFor(() => expect(mockSocket.send).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(mockSocket.send).toHaveBeenNthCalledWith(1, frameOf('uuid-1'));
    expect(mockSocket.send).toHaveBeenNthCalledWith(2, frameOf('uuid-1'));
    await waitFor(() => expect(pendingOf(result.current.items)).toEqual([]));
    expect(ids(result.current.items).filter((id) => id === 'ack-3')).toEqual(['ack-3']);
  });

  it('H4 a refusal that is not retryable (CHAT_MESSAGE_REJECTED) is a failed bubble with its code; retry sends it again', async () => {
    mockSocket.send
      .mockRejectedValueOnce(
        appError({ code: 'CHAT_MESSAGE_REJECTED', status: 422, retryable: false }),
      )
      .mockResolvedValueOnce(ackFrame('ack-4'));
    const { result } = await mount();
    await act(async () => {
      await result.current.send('Hola');
    });
    await waitFor(() =>
      expect(pendingOf(result.current.items)).toEqual([
        expect.objectContaining({
          clientMessageId: 'uuid-1',
          status: 'failed',
          error: expect.objectContaining({ code: 'CHAT_MESSAGE_REJECTED' }),
        }),
      ]),
    );

    await act(async () => {
      await result.current.retry('uuid-1');
    });

    expect(mockSocket.send).toHaveBeenCalledTimes(2);
    expect(mockSocket.send).toHaveBeenLastCalledWith(frameOf('uuid-1'));
    await waitFor(() => expect(pendingOf(result.current.items)).toEqual([]));
    expect(ids(result.current.items)).toContain('ack-4');
  });

  it('H4 discard removes the refused message from the queue: a later drain does not send it again', async () => {
    mockSocket.send.mockRejectedValueOnce(
      appError({ code: 'CHAT_MESSAGE_REJECTED', status: 422, retryable: false }),
    );
    jest.mocked(Crypto.randomUUID).mockReturnValue('uuid-2');
    const { result } = await mount();
    await act(async () => {
      await result.current.send('Adeu');
    });
    await waitFor(() =>
      expect(pendingOf(result.current.items)).toEqual([
        expect.objectContaining({ clientMessageId: 'uuid-2', status: 'failed' }),
      ]),
    );

    await act(async () => {
      result.current.discard('uuid-2');
    });
    await act(async () => {
      await drain(ME.id);
    });

    expect(pendingOf(result.current.items)).toEqual([]);
    expect(mockSocket.send).toHaveBeenCalledTimes(1);
  });

  it('H5 NOT_SUBSCRIBED makes the bubble failed with its code, and the hook joins the room again once', async () => {
    mockSocket.send.mockRejectedValueOnce(appError({ code: 'NOT_SUBSCRIBED', retryable: true }));
    const { result } = await mount();

    await act(async () => {
      await result.current.send('Hola');
    });

    await waitFor(() =>
      expect(pendingOf(result.current.items)).toEqual([
        expect.objectContaining({
          status: 'failed',
          error: expect.objectContaining({ code: 'NOT_SUBSCRIBED' }),
        }),
      ]),
    );
    expect(new Set(mockSocket.attempts)).toEqual(new Set([0, 1]));
  });

  it('H6 FORBIDDEN on a send takes the person out of the room: revoked becomes true', async () => {
    mockSocket.send.mockRejectedValueOnce(
      appError({ code: 'FORBIDDEN', status: 403, retryable: false }),
    );
    const { result } = await mount();

    await act(async () => {
      await result.current.send('Hola');
    });

    await waitFor(() => expect(result.current.revoked).toBe(true));
  });

  it.each(['ACCOUNT_SUSPENDED', 'ACCOUNT_DELETED'])(
    'H6 %s ends the session and sends the person to /login with the reason',
    async (code) => {
      mockSocket.send.mockRejectedValueOnce(appError({ code, status: 403, retryable: false }));
      const { result } = await mount();

      await act(async () => {
        await result.current.send('Hola');
      });

      await waitFor(() =>
        expect(mockReplace).toHaveBeenCalledWith({ pathname: '/login', params: { notice: code } }),
      );
      expect(clearSession).toHaveBeenCalledTimes(1);
    },
  );

  it('H8 a sent event of an entry of this room adds its message to the history, although this hook did not send it', async () => {
    mockSocket.status = 'connecting';
    await enqueue(ME.id, {
      kind: 'chat.message',
      resourceKey: TARGET,
      payload: { target: TARGET, text: 'Des d’un altre lloc' },
      idempotencyKey: 'cid-5',
    });
    const { result } = await mount();
    mockSocket.send.mockResolvedValueOnce(ackFrame('ack-8'));

    await setSocket('open');
    // Another drain (the sync of the app, not this hook) sends it.
    await act(async () => {
      await drain(ME.id);
    });

    await waitFor(() =>
      expect(result.current.items).toContainEqual(
        expect.objectContaining({
          kind: 'message',
          message: expect.objectContaining({ id: 'ack-8', text: 'Des d’un altre lloc' }),
        }),
      ),
    );
    expect(pendingOf(result.current.items)).toEqual([]);
  });

  it('H9 SEND_UNCERTAIN is not an uncertain bubble: it stays sending while the outbox sends it again', async () => {
    mockSocket.send.mockRejectedValueOnce(appError({ code: 'SEND_UNCERTAIN', retryable: true }));
    const { result } = await mount();

    await act(async () => {
      await result.current.send('Hola');
    });

    expect(pendingOf(result.current.items)).toEqual([
      expect.objectContaining({ clientMessageId: 'uuid-1', status: 'sending', text: 'Hola' }),
    ]);
    expect(result.current.items).not.toContainEqual(
      expect.objectContaining({ status: 'uncertain' }),
    );

    // The retry of the outbox goes through, and the bubble ends.
    await waitFor(() => expect(mockSocket.send).toHaveBeenCalledTimes(2), { timeout: 3000 });
    await waitFor(() => expect(pendingOf(result.current.items)).toEqual([]));
  });
});
