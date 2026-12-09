// TG-792 (PR 4 del xat, correcció 1): el socketClient REAL (sense mock) i el motor de la cua. Un 429
// o un 5xx del servidor es transmet una sola vegada per intent de la cua, i la cua reintenta tres
// cops en total (no nou: tres del socket per tres de la cua).
import { installFakeWebSocket, lastSocket, wsProblem } from '../../../__mocks__/fakeWebSocket';
import { wipeOfflineDb } from '../../shared/offline/db';
import { drain, enqueue, listByResource } from '../../shared/offline/outbox';
import {
  _resetSocketForTests,
  releaseSocket,
  retainSocket,
} from '../../shared/realtime/socketClient';
import { registerDirectChatExecutors } from '../direct-chat/outbox';
import { registerChatExecutors } from './outbox';

// Sense jitter els esperes són exactes: la cua espera 1 s i després 2 s.
jest.mock('../../shared/utils/backoff', () => ({ jitter: (base: number) => base }));

/** The outbox engine makes three attempts in total (TG-792, D1). */
const OUTBOX_ATTEMPTS = 3;

const CASES = {
  chat: {
    kind: 'chat.message',
    resourceKey: 'chat:event:e1',
    payload: { target: 'chat:event:e1', text: 'Hola' },
    frameType: 'message',
    register: registerChatExecutors,
  },
  dm: {
    kind: 'dm.message',
    resourceKey: 'conv-1',
    payload: { text: 'Hola' },
    frameType: 'dm.send',
    register: registerDirectChatExecutors,
  },
} as const;

async function connect() {
  retainSocket({ getToken: async () => 'access-1', refresh: async () => undefined });
  await jest.advanceTimersByTimeAsync(0);
  lastSocket().serverOpen();
  lastSocket().serverSend({ type: 'auth', payload: {} });
  await jest.advanceTimersByTimeAsync(0);
}

/** Answers with the same refusal every request of `frameType` written and not answered yet. */
function refuseWrittenRequests(frameType: string, status: number, code: string, answered: number) {
  const socket = lastSocket();
  for (let index = answered; index < socket.sent.length; index += 1) {
    const frame = socket.sent[index];
    if (frame?.type !== frameType) continue;
    socket.serverSend({ type: 'error', id: frame.id as string, payload: wsProblem(status, code) });
  }
  return socket.sent.length;
}

beforeEach(async () => {
  jest.useFakeTimers();
  installFakeWebSocket();
  _resetSocketForTests();
  await wipeOfflineDb();
  await connect();
});

afterEach(() => {
  releaseSocket();
  _resetSocketForTests();
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('la cua i el socket fan els reintents una sola vegada (TG-792, correcció 1)', () => {
  it.each([
    ['chat', 429, 'RATE_LIMITED'],
    ['chat', 503, 'SERVICE_UNAVAILABLE'],
    ['dm', 429, 'RATE_LIMITED'],
    ['dm', 503, 'SERVICE_UNAVAILABLE'],
  ] as const)(
    '%s: un %i %s del servidor es transmet una vegada per intent i la cua fa %i intents en total',
    async (which, status, code) => {
      const { kind, resourceKey, payload, frameType, register } = CASES[which];
      register();
      await enqueue('u1', { kind, resourceKey, payload, idempotencyKey: 'cid-1' });
      const drained = drain('u1');
      let answered = 0;
      for (let tick = 0; tick < 20; tick += 1) {
        answered = refuseWrittenRequests(frameType, status, code, answered);
        await jest.advanceTimersByTimeAsync(1000);
      }
      await drained;

      expect(lastSocket().sentOfType(frameType)).toHaveLength(OUTBOX_ATTEMPTS);
      const [entry] = await listByResource('u1', resourceKey, kind);
      expect(entry).toMatchObject({ status: 'failed', errorCode: code, attempts: OUTBOX_ATTEMPTS });
    },
  );
});
