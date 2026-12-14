import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { makeMessage, makeRoom } from '../../../../__mocks__/chat';
import type { ServerFrame } from '../../../shared/realtime';
import { type ChatRoom, listRooms } from '../api/chat';
import { useRooms } from './useChat';

jest.mock('../api/chat', () => ({ listRooms: jest.fn() }));

let mockStatus = 'open';
let mockListener: ((frame: ServerFrame) => void) | undefined;
const mockUnsubscribe = jest.fn();
const mockSubscribe = jest.fn((listener: (frame: ServerFrame) => void) => {
  mockListener = listener;
  return mockUnsubscribe;
});
jest.mock('../../../shared/realtime', () => ({
  useSocket: () => ({ status: mockStatus, subscribePrivate: mockSubscribe }),
}));
jest.mock('../../auth/socketAuth', () => ({ socketAuth: {} }));

const roomSaying = (text: string) =>
  [makeRoom({ last_message: makeMessage(1, { text }) })] as ChatRoom[];

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  mockStatus = 'open';
  jest.clearAllMocks();
  jest.mocked(listRooms).mockResolvedValue(roomSaying('Vell'));
});
afterEach(() => client.clear());

describe('TG-865: the rooms are read again by themselves', () => {
  it('shows the new last message when a room of hers has activity', async () => {
    const { result } = await renderHook(() => useRooms(), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual(roomSaying('Vell')));
    jest.mocked(listRooms).mockResolvedValue(roomSaying('Nou'));

    await act(async () =>
      mockListener?.({ type: 'chat.activity', payload: { room: 'chat:event:e-1' } }),
    );

    await waitFor(() => expect(result.current.data).toEqual(roomSaying('Nou')));
  });

  it('asks for nothing when the private frame is about something else', async () => {
    const { result } = await renderHook(() => useRooms(), { wrapper });
    await waitFor(() => expect(result.current.data).toBeDefined());

    await act(async () => mockListener?.({ type: 'dm.message', payload: {} }));

    expect(listRooms).toHaveBeenCalledTimes(1);
  });

  it('catches up on what was said while the connection was down', async () => {
    const { result, rerender } = await renderHook(
      ({ status }: { status: string }) => {
        mockStatus = status;
        return useRooms();
      },
      { wrapper, initialProps: { status: 'open' } },
    );
    await waitFor(() => expect(result.current.data).toEqual(roomSaying('Vell')));
    jest.mocked(listRooms).mockResolvedValue(roomSaying('Nou'));

    await rerender({ status: 'reconnecting' });
    expect(listRooms).toHaveBeenCalledTimes(1);
    await rerender({ status: 'open' });

    await waitFor(() => expect(result.current.data).toEqual(roomSaying('Nou')));
  });

  it('stops listening when the list goes away', async () => {
    const { unmount } = await renderHook(() => useRooms(), { wrapper });
    expect(mockUnsubscribe).not.toHaveBeenCalled();

    await unmount();

    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
  });
});
