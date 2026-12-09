/**
 * TG-66 criteri 3 (review de la PR #249): a chat message written without connection goes out when
 * the connection is back or the app opens, also if no chat screen is open. While one waits in the
 * outbox the socket is kept open, and the rooms of the waiting messages are joined.
 */
import { onlineManager } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { listWaiting, subscribe as subscribeToOutbox } from '../../shared/offline/outbox';
import { releaseSocket, retainSocket, subscribe } from '../../shared/realtime/socketClient';
import { socketAuth } from '../auth/socketAuth';
import { useQueuedChatSocket } from './useQueuedChatSocket';

jest.mock('../../shared/offline/outbox', () => ({
  listWaiting: jest.fn(),
  subscribe: jest.fn(),
}));
jest.mock('../../shared/realtime/socketClient', () => ({
  retainSocket: jest.fn(),
  releaseSocket: jest.fn(),
  subscribe: jest.fn(),
}));

type Entry = { kind: string; payload: Record<string, unknown>; resourceKey: string | null };
const chat = (target: string): Entry => ({
  kind: 'chat.message',
  payload: { target },
  resourceKey: target,
});
const dm = (conversation: string): Entry => ({
  kind: 'dm.message',
  payload: {},
  resourceKey: conversation,
});

let waiting: Entry[];
let notify: () => void;
let leaveRoom: jest.Mock;

beforeEach(() => {
  waiting = [];
  leaveRoom = jest.fn();
  jest.mocked(listWaiting).mockImplementation(async () => waiting as never);
  jest.mocked(subscribeToOutbox).mockImplementation((listener) => {
    notify = () => listener({ type: 'changed' });
    return () => undefined;
  });
  jest.mocked(subscribe).mockReturnValue(leaveRoom);
  onlineManager.setOnline(true);
});

afterEach(() => {
  jest.clearAllMocks();
});

describe('useQueuedChatSocket (TG-66, review de la PR #249)', () => {
  it('keeps the socket closed while no chat message waits', async () => {
    await renderHook(() => useQueuedChatSocket('u1'));
    await act(async () => {});

    expect(listWaiting).toHaveBeenCalledWith('u1', ['chat.message', 'dm.message']);
    expect(retainSocket).not.toHaveBeenCalled();
  });

  it('opens the socket and joins the room of a waiting chat message', async () => {
    waiting = [chat('event:e1')];

    await renderHook(() => useQueuedChatSocket('u1'));

    await waitFor(() => expect(retainSocket).toHaveBeenCalledWith(socketAuth));
    expect(subscribe).toHaveBeenCalledWith('event:e1', expect.any(Function));
  });

  it('opens the socket for a waiting direct message, without joining any room', async () => {
    waiting = [dm('c1')];

    await renderHook(() => useQueuedChatSocket('u1'));

    await waitFor(() => expect(retainSocket).toHaveBeenCalledTimes(1));
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('joins each room once and releases everything when the outbox is empty again', async () => {
    waiting = [chat('event:e1'), chat('event:e1'), chat('event:e2')];
    await renderHook(() => useQueuedChatSocket('u1'));
    await waitFor(() => expect(retainSocket).toHaveBeenCalledTimes(1));
    expect(subscribe).toHaveBeenCalledTimes(2);

    waiting = [];
    await act(async () => notify());

    await waitFor(() => expect(releaseSocket).toHaveBeenCalledTimes(1));
    expect(leaveRoom).toHaveBeenCalledTimes(2);
  });

  it('does not open the socket without connection', async () => {
    onlineManager.setOnline(false);
    waiting = [chat('event:e1')];

    await renderHook(() => useQueuedChatSocket('u1'));
    await act(async () => {});

    expect(retainSocket).not.toHaveBeenCalled();
  });

  it('does nothing without a session', async () => {
    waiting = [chat('event:e1')];

    await renderHook(() => useQueuedChatSocket(undefined));
    await act(async () => {});

    expect(listWaiting).not.toHaveBeenCalled();
    expect(retainSocket).not.toHaveBeenCalled();
  });

  it('releases the socket on unmount', async () => {
    waiting = [chat('event:e1')];
    const { unmount } = await renderHook(() => useQueuedChatSocket('u1'));
    await waitFor(() => expect(retainSocket).toHaveBeenCalledTimes(1));

    await unmount();

    expect(releaseSocket).toHaveBeenCalledTimes(1);
    expect(leaveRoom).toHaveBeenCalledTimes(1);
  });
});
