// TG-792 (PR 4 del xat, criteris X1 a X6): l'executor de `chat.message`, registrat fora de React
// com els de quiz i events. El socket es simula al mòdul `shared/realtime/socketClient`.
import { AppError } from '../../shared/errors';
import type { OutboxEntry, OutboxExecutor } from '../../shared/offline/outbox';
import { registerExecutor } from '../../shared/offline/outbox';
import { getSocketState, send } from '../../shared/realtime/socketClient';
import { achievementKeys } from '../achievements/hooks/useMyAchievements';

jest.mock('../../shared/offline/outbox', () => ({
  ...jest.requireActual('../../shared/offline/outbox'),
  registerExecutor: jest.fn(),
}));

jest.mock('../../shared/realtime/socketClient', () => ({
  ...jest.requireActual('../../shared/realtime/socketClient'),
  send: jest.fn(),
  getSocketState: jest.fn(),
}));

/** Els límits de TG-792 no són al contracte de `OutboxExecutor` encara (vegeu outbox.test.ts). */
type AckExecutor = Omit<OutboxExecutor, 'send'> & {
  send: (entry: OutboxEntry) => Promise<unknown>;
  maxAttempts?: number;
  canSend?: () => boolean;
};

type ChatOutbox = { registerChatExecutors: () => void };

const ACK_AT = '2026-12-04T21:31:00.000Z';

/** The executor the app registers for `kind` (registerChatExecutors, called once at start). */
function registeredExecutor(kind: string): AckExecutor {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  (require('./outbox') as ChatOutbox).registerChatExecutors();
  const call = jest.mocked(registerExecutor).mock.calls.find(([registered]) => registered === kind);
  expect(call).toBeDefined();
  return call![1] as unknown as AckExecutor;
}

function entryOf(overrides: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    id: 1,
    userId: 'u1',
    kind: 'chat.message',
    resourceKey: 'chat:event:e1',
    payload: { target: 'chat:event:e1', text: 'Hola' },
    idempotencyKey: 'cid-1',
    clientUpdatedAt: ACK_AT,
    status: 'sending',
    errorCode: null,
    attempts: 0,
    createdAt: ACK_AT,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getSocketState).mockReturnValue({ status: 'open', error: null });
});

describe('the executor of chat.message (TG-792, PR 4)', () => {
  it('X1 sends the frame of the room with the text and the client_message_id, and resolves with the ack {id, sent_at}', async () => {
    const executor = registeredExecutor('chat.message');
    jest.mocked(send).mockResolvedValue({
      type: 'message',
      id: 'req-1',
      room: 'chat:event:e1',
      payload: { id: 'srv-1', sent_at: ACK_AT },
    });

    const ack = await executor.send(entryOf());

    // One attempt on the socket: the outbox decides the retries (TG-792, D1).
    expect(send).toHaveBeenCalledWith(
      {
        type: 'message',
        room: 'chat:event:e1',
        payload: { text: 'Hola', client_message_id: 'cid-1' },
      },
      { attempts: 1 },
    );
    // A message the server stored now waits for its verdict (TG-81).
    expect(ack).toEqual({ id: 'srv-1', sent_at: ACK_AT, moderation_status: 'pending' });
  });

  it('X3 bis a NOT_SUBSCRIBED keeps the status and the correlation id of the server error (TG-792, correcció 7)', async () => {
    const executor = registeredExecutor('chat.message');
    jest.mocked(send).mockRejectedValue(
      new AppError({
        kind: 'http',
        code: 'NOT_SUBSCRIBED',
        status: 409,
        correlationId: 'c-42',
        retryable: true,
      }),
    );

    const error = await executor.send(entryOf()).catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      code: 'NOT_SUBSCRIBED',
      status: 409,
      correlationId: 'c-42',
      retryable: false,
    });
  });

  // TG-792 (correcció 5): as in direct-chat, an ack without a string id or sent_at is not an answer
  // to trust, and it is not retried.
  it.each([
    ['without id', { sent_at: ACK_AT }],
    ['without sent_at', { id: 'srv-1' }],
    ['with a numeric id', { id: 1, sent_at: ACK_AT }],
  ])('X7 an ack %s is INVALID_RESPONSE, not retryable', async (_, payload) => {
    const executor = registeredExecutor('chat.message');
    jest.mocked(send).mockResolvedValue({ type: 'message', payload });

    const error = await executor.send(entryOf()).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'INVALID_RESPONSE', retryable: false });
  });

  it.each(['connecting', 'reconnecting', 'closed'] as const)(
    'X2 with the socket %s it cannot send: canSend is false and send is not called',
    (status) => {
      jest.mocked(getSocketState).mockReturnValue({ status, error: null });
      const executor = registeredExecutor('chat.message');

      expect(executor.canSend?.()).toBe(false);
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('X2 with the socket open canSend is true', () => {
    const executor = registeredExecutor('chat.message');

    expect(executor.canSend?.()).toBe(true);
  });

  it('X3 a NOT_SUBSCRIBED of the server makes send reject with a non-retryable AppError', async () => {
    const executor = registeredExecutor('chat.message');
    jest
      .mocked(send)
      .mockRejectedValue(new AppError({ kind: 'http', code: 'NOT_SUBSCRIBED', retryable: true }));

    const error = await executor.send(entryOf()).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'NOT_SUBSCRIBED', retryable: false });
  });

  it('X5 a second send of the same entry (a retry) carries the same client_message_id', async () => {
    const executor = registeredExecutor('chat.message');
    jest.mocked(send).mockResolvedValue({
      type: 'message',
      payload: { id: 'srv-1', sent_at: ACK_AT },
    });
    const entry = entryOf({ idempotencyKey: 'cid-7' });

    await executor.send(entry);
    await executor.send(entry);

    expect(send).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ payload: expect.objectContaining({ client_message_id: 'cid-7' }) }),
      { attempts: 1 },
    );
    expect(send).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ payload: expect.objectContaining({ client_message_id: 'cid-7' }) }),
      { attempts: 1 },
    );
  });

  it('X6 allows 3 attempts at most and reads the chat list and the achievements again after a message (TG-865, TG-862)', () => {
    const executor = registeredExecutor('chat.message');

    expect(executor.maxAttempts).toBe(3);
    expect(executor.invalidates(entryOf())).toEqual([['chat', 'rooms'], achievementKeys.mine()]);
  });
});
