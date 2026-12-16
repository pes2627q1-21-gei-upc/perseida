// TG-792 (PR 4 del xat, criteris X2, X4, X5 i X6): l'executor de `dm.message`, registrat fora de
// React. El socket es simula al mòdul `shared/realtime/socketClient`.
import { AppError } from '../../shared/errors';
import type { OutboxEntry, OutboxExecutor } from '../../shared/offline/outbox';
import { registerExecutor } from '../../shared/offline/outbox';
import { getSocketState, send } from '../../shared/realtime/socketClient';
import { directChatKeys } from './hooks/useDirectChat';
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

type DirectOutbox = { registerDirectChatExecutors: () => void };

const ACK_AT = '2026-12-04T21:31:00.000Z';

/** The executor the app registers for `kind` (registerDirectChatExecutors, called once at start). */
function registeredExecutor(kind: string): AckExecutor {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  (require('./outbox') as DirectOutbox).registerDirectChatExecutors();
  const call = jest.mocked(registerExecutor).mock.calls.find(([registered]) => registered === kind);
  expect(call).toBeDefined();
  return call![1] as unknown as AckExecutor;
}

/** A `dm.message` of the conversation c-1: its resource is the conversation id. */
function dmEntryOf(overrides: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    id: 1,
    userId: 'u1',
    kind: 'dm.message',
    resourceKey: 'c-1',
    payload: { conversation_id: 'c-1', text: 'Hola' },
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

describe('the executor of dm.message (TG-792, PR 4)', () => {
  it('X4 sends dm.send with the conversation, the text and the client_message_id, and resolves with the ack', async () => {
    const executor = registeredExecutor('dm.message');
    jest.mocked(send).mockResolvedValue({
      type: 'dm.send',
      payload: { id: 'dm-1', sent_at: ACK_AT },
    });

    const ack = await executor.send(dmEntryOf());

    // One attempt on the socket: the outbox decides the retries (TG-792, D1).
    expect(send).toHaveBeenCalledWith(
      {
        type: 'dm.send',
        payload: { conversation_id: 'c-1', text: 'Hola', client_message_id: 'cid-1' },
      },
      { attempts: 1 },
    );
    // A message the server stored now waits for its verdict (TG-81).
    expect(ack).toEqual({ id: 'dm-1', sent_at: ACK_AT, moderation_status: 'pending' });
  });

  it.each([
    ['without id', { sent_at: ACK_AT }],
    ['without sent_at', { id: 'dm-1' }],
  ])(
    'X4 an ack of dm.send %s rejects with INVALID_RESPONSE, not retryable',
    async (_case, payload) => {
      const executor = registeredExecutor('dm.message');
      jest.mocked(send).mockResolvedValue({ type: 'dm.send', payload });

      const error = await executor.send(dmEntryOf()).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code: 'INVALID_RESPONSE', retryable: false });
    },
  );

  it('X2 with the socket closed it cannot send: canSend is false and send is not called', () => {
    jest.mocked(getSocketState).mockReturnValue({ status: 'closed', error: null });
    const executor = registeredExecutor('dm.message');

    expect(executor.canSend?.()).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('X5 a second send of the same entry (a retry) carries the same client_message_id', async () => {
    const executor = registeredExecutor('dm.message');
    jest.mocked(send).mockResolvedValue({
      type: 'dm.send',
      payload: { id: 'dm-1', sent_at: ACK_AT },
    });
    const entry = dmEntryOf({ idempotencyKey: 'cid-7' });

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

  it('X6 allows 3 attempts at most and invalidates the conversations of the direct chat after a message', () => {
    const executor = registeredExecutor('dm.message');

    expect(executor.maxAttempts).toBe(3);
    expect(executor.invalidates(dmEntryOf())).toContainEqual(directChatKeys.conversations);
  });

  it('TG-862 after a message the achievements are read again, so the profile shows it', () => {
    expect(registeredExecutor('dm.message').invalidates(dmEntryOf())).toContainEqual(
      achievementKeys.mine(),
    );
  });
});
