// TG-792 (correcció 8): la cua de missatges del xat, extreta de useLiveConversation. Els tests fan
// servir el motor real de la cua (la BD de prova i els executors registrats per al test).
import { act, renderHook } from '@testing-library/react-native';

import { wipeOfflineDb } from '../../../shared/offline/db';
import { drain, enqueue, type OutboxEntry, registerExecutor } from '../../../shared/offline/outbox';
import { useQueuedMessages } from './useQueuedMessages';

jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => 'uuid-1'),
}));

const TARGET = 'chat:event:e1';
const KIND = 'chat.message';
const ME = { id: 'u1' };

function sendingOk(): jest.Mock {
  return jest.fn(async () => ({ id: 'srv-1', sent_at: '2026-12-04T21:31:00Z' }));
}

function registerWith(send: (entry: OutboxEntry) => Promise<unknown>): jest.Mock {
  const mockSend = jest.fn(send);
  registerExecutor(KIND, { send: mockSend, invalidates: () => [] });
  return mockSend;
}

/** Lets the reads of the outbox that a change starts finish. */
async function settle() {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function queue(text: string, clientMessageId: string) {
  await enqueue('u1', {
    kind: KIND,
    resourceKey: TARGET,
    payload: { target: TARGET, text, client_message_id: clientMessageId },
    idempotencyKey: clientMessageId,
  });
}

beforeEach(async () => {
  await wipeOfflineDb();
});

describe('useQueuedMessages: la cua del xat per a la persona i la sala (TG-792, correcció 8)', () => {
  it('returns, newest first, the bubbles of the messages of the person that wait in the outbox, as sending', async () => {
    await queue('Primer', 'cid-1');
    await queue('Segon', 'cid-2');

    const { result } = await renderHook(() => useQueuedMessages(TARGET, KIND, ME));
    await settle();

    expect(result.current.pending).toEqual([
      { clientMessageId: 'cid-2', text: 'Segon', status: 'sending' },
      { clientMessageId: 'cid-1', text: 'Primer', status: 'sending' },
    ]);
  });

  it('shows nothing while nobody is signed in, even if the outbox holds messages', async () => {
    await queue('Hola', 'cid-1');

    const { result } = await renderHook(() => useQueuedMessages(TARGET, KIND, undefined));
    await settle();

    expect(result.current.pending).toEqual([]);
  });

  it('send queues the text with a new client_message_id, and drains the outbox', async () => {
    const send = registerWith(sendingOk());
    const { result } = await renderHook(() => useQueuedMessages(TARGET, KIND, ME));
    await settle();

    await act(async () => {
      await result.current.send('Hola');
    });
    await settle();

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toMatchObject({
      kind: KIND,
      resourceKey: TARGET,
      idempotencyKey: 'uuid-1',
      payload: { target: TARGET, text: 'Hola', client_message_id: 'uuid-1' },
    });
  });

  it('the bubble of a message leaves the pending list as soon as it is sent', async () => {
    registerWith(sendingOk());
    await queue('Hola', 'cid-1');
    const { result } = await renderHook(() => useQueuedMessages(TARGET, KIND, ME));
    await settle();
    expect(result.current.pending).toHaveLength(1);

    await act(async () => {
      await drain('u1');
    });
    await settle();

    expect(result.current.pending).toEqual([]);
  });

  it('discard drops the bubble and its entry of the outbox', async () => {
    const send = registerWith(sendingOk());
    await queue('Hola', 'cid-1');
    const { result } = await renderHook(() => useQueuedMessages(TARGET, KIND, ME));
    await settle();

    await act(async () => {
      result.current.discard('cid-1');
    });
    await settle();
    await act(async () => {
      await drain('u1');
    });

    expect(result.current.pending).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it('retry sends again a failed message with its own client_message_id', async () => {
    const send = registerWith(async () => {
      throw new Error('a non-AppError failure');
    });
    await queue('Hola', 'cid-1');
    await act(async () => {
      await drain('u1');
    });
    await settle();
    const { result } = await renderHook(() => useQueuedMessages(TARGET, KIND, ME));
    await settle();
    expect(result.current.pending).toEqual([
      expect.objectContaining({ clientMessageId: 'cid-1', status: 'failed' }),
    ]);

    send.mockImplementation(async () => ({ id: 'srv-1', sent_at: '2026-12-04T21:31:00Z' }));
    await act(async () => {
      await result.current.retry('cid-1');
    });
    await settle();

    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ idempotencyKey: 'cid-1' }));
    expect(result.current.pending).toEqual([]);
  });
});
