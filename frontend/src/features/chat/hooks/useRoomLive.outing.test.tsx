import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { makeMessage, makeOutingRoom, makePage, OUTING_ID, PAU } from '../../../../__mocks__/chat';
import { mockUserProfile } from '../../../../__mocks__/profile';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { saveTokens } from '../../auth/tokenStorage';
import { outingKeys } from '../../outings/hooks/useOutings';
import { chatKeys } from './useChat';
import type { ChatSocketHandlers } from './useChatSocket';
import { useRoomLive } from './useRoomLive';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => 'uuid-1') }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

// The live connection has its own tests: here the test calls the handlers as the server would.
const mockSocket = { rooms: [] as string[], handlers: undefined as ChatSocketHandlers | undefined };
jest.mock('./useChatSocket', () => ({
  useChatSocket: (room: string, handlers: ChatSocketHandlers) => {
    mockSocket.rooms.push(room);
    mockSocket.handlers = handlers;
    return { status: 'open', error: null, sendMessage: jest.fn(), reconnect: jest.fn() };
  },
}));

const ROOM_PATH = `/api/outings/${OUTING_ID}/chat/room`;
const MESSAGES_PATH = `/api/outings/${OUTING_ID}/chat/messages`;

let client: QueryClient;
let calls: { method: string; path: string }[];
// Once she is out the server refuses what the room asks for again.
let left = false;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

async function mountRoom() {
  const hook = await renderHook(() => useRoomLive(OUTING_ID, 'outing'), { wrapper });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  return hook;
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: Infinity } } });
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  mockSocket.rooms = [];
  mockSocket.handlers = undefined;
  calls = [];
  left = false;
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const path = new URL(request.url).pathname;
    calls.push({ method: request.method, path });
    if (left) return problemResponse(403, 'FORBIDDEN');
    if (request.method === 'PUT' && path === ROOM_PATH) return jsonResponse(makeOutingRoom());
    if (request.method === 'GET' && path === MESSAGES_PATH)
      return jsonResponse(makePage([makeMessage(2, { author: PAU })]));
    return problemResponse(404, 'NOT_FOUND');
  });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('useRoomLive, the room of an outing (TG-668)', () => {
  it('opens the room of the outing (PUT) and loads its history', async () => {
    const { result } = await mountRoom();

    expect(calls.filter((call) => call.method === 'PUT').map((call) => call.path)).toEqual([
      ROOM_PATH,
    ]);
    expect(calls.some((call) => call.method === 'GET' && call.path === MESSAGES_PATH)).toBe(true);
    expect(result.current.items.some((item) => item.kind === 'message')).toBe(true);
  });

  it('joins the live room chat:outing:<id>, not the one of an event', async () => {
    await mountRoom();

    expect(mockSocket.rooms.length).toBeGreaterThan(0);
    expect(new Set(mockSocket.rooms)).toEqual(new Set([`chat:outing:${OUTING_ID}`]));
  });

  it('keeps its history under the key of the outing', async () => {
    await mountRoom();

    expect(client.getQueryData(chatKeys.messages(OUTING_ID))).toBeDefined();
  });

  it('is taken out of the room when the server revokes it (leaving the outing)', async () => {
    const { result } = await mountRoom();
    expect(result.current.revoked).toBe(false);

    await act(async () => mockSocket.handlers?.onRevoked());

    expect(result.current.revoked).toBe(true);
  });

  it('on being taken out it also reads the outings again: she is no longer in it', async () => {
    client.setQueryData(outingKeys.detail(OUTING_ID), { id: OUTING_ID, is_participant: true });
    await mountRoom();

    await act(async () => mockSocket.handlers?.onRevoked());

    expect(client.getQueryState(outingKeys.detail(OUTING_ID))?.isInvalidated).toBe(true);
  });

  it('on being taken out it forgets the room and the history of the outing', async () => {
    await mountRoom();
    const before = calls.length;
    left = true;

    await act(async () => mockSocket.handlers?.onRevoked());

    expect(client.getQueryData(chatKeys.room(OUTING_ID))).toBeUndefined();
    expect(client.getQueryData(chatKeys.messages(OUTING_ID))).toBeUndefined();
    expect(before).toBeGreaterThan(0);
  });

  it('an event room taken out keeps the outings alone', async () => {
    client.setQueryData(outingKeys.detail('x'), { id: 'x' });
    const hook = await renderHook(() => useRoomLive(OUTING_ID.replace('2', '3')), { wrapper });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false)).catch(() => undefined);

    await act(async () => mockSocket.handlers?.onRevoked());

    expect(client.getQueryState(outingKeys.detail('x'))?.isInvalidated).toBe(false);
  });
});
