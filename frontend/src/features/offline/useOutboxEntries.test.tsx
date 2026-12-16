/**
 * TG-66 #794 (PR 5b): the operations of the person that wait in the outbox, for the screens.
 */
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { createFakeOutbox, makeEntry } from '../../../__mocks__/outboxEntries';
import { useOutboxEntries } from './useOutboxEntries';

const mockOutbox = createFakeOutbox();
jest.mock('../../shared/offline/outbox', () => ({
  list: (userId: string) => mockOutbox.list(userId),
  subscribe: (listener: () => void) => mockOutbox.subscribe(listener),
}));

const ids = (entries: { id: number }[]) => entries.map((entry) => entry.id);

beforeEach(() => {
  mockOutbox.entries = [];
  mockOutbox.listeners.clear();
  jest.clearAllMocks();
});

describe('useOutboxEntries (TG-66 #794)', () => {
  it('loads the operations of the person, in the order of the outbox', async () => {
    mockOutbox.entries = [
      makeEntry({ id: 1 }),
      makeEntry({ id: 2, userId: 'u2' }),
      makeEntry({ id: 3, kind: 'post.delete', status: 'failed' }),
      makeEntry({ id: 4, kind: 'quiz.answer', status: 'sending' }),
    ];

    const { result } = await renderHook(() => useOutboxEntries('u1'));

    await waitFor(() => expect(ids(result.current)).toEqual([1, 3, 4]));
    expect(mockOutbox.list).toHaveBeenCalledWith('u1');
  });

  it('leaves out the chat and direct messages, already shown in the conversation', async () => {
    mockOutbox.entries = [
      makeEntry({ id: 1, kind: 'chat.message' }),
      makeEntry({ id: 2, kind: 'post.create' }),
      makeEntry({ id: 3, kind: 'dm.message', status: 'failed' }),
    ];

    const { result } = await renderHook(() => useOutboxEntries('u1'));

    await waitFor(() => expect(ids(result.current)).toEqual([2]));
  });

  it('reads the outbox again when it changes', async () => {
    const { result } = await renderHook(() => useOutboxEntries('u1'));
    await waitFor(() => expect(mockOutbox.list).toHaveBeenCalled());
    expect(result.current).toEqual([]);

    mockOutbox.entries = [makeEntry({ id: 7 })];
    await act(async () => mockOutbox.emit());

    await waitFor(() => expect(ids(result.current)).toEqual([7]));

    mockOutbox.entries = [];
    await act(async () => mockOutbox.emit());

    await waitFor(() => expect(result.current).toEqual([]));
  });

  it('stops listening when it unmounts', async () => {
    const { unmount } = await renderHook(() => useOutboxEntries('u1'));
    await waitFor(() => expect(mockOutbox.listeners.size).toBe(1));

    await unmount();

    expect(mockOutbox.listeners.size).toBe(0);
  });

  it('is empty without a person, and does not read the outbox', async () => {
    mockOutbox.entries = [makeEntry({ id: 1 })];

    const { result } = await renderHook(() => useOutboxEntries(undefined));
    await act(async () => mockOutbox.emit());

    expect(result.current).toEqual([]);
    expect(mockOutbox.list).not.toHaveBeenCalled();
  });

  it('shows the operations of the new person when the person changes, and none without one', async () => {
    mockOutbox.entries = [makeEntry({ id: 1 }), makeEntry({ id: 2, userId: 'u2' })];
    const { result, rerender } = await renderHook(
      ({ userId }: { userId: string | undefined }) => useOutboxEntries(userId),
      { initialProps: { userId: 'u1' as string | undefined } },
    );
    await waitFor(() => expect(ids(result.current)).toEqual([1]));

    await rerender({ userId: 'u2' });
    await waitFor(() => expect(ids(result.current)).toEqual([2]));

    await rerender({ userId: undefined });
    expect(result.current).toEqual([]);
  });
});
