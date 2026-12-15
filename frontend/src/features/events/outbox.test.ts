// TG-66: the executors of the subscriptions send what the outbox kept, with the same API functions.
import { launchEvent } from '../../../__mocks__/events';
import { problemResponse } from '../../../__mocks__/apod';
import { AppError } from '../../shared/errors';
import {
  type OutboxEntry,
  type OutboxExecutor,
  registerExecutor,
} from '../../shared/offline/outbox';
import { saveTokens } from '../auth/tokenStorage';
import { achievementKeys } from '../achievements/hooks/useMyAchievements';
import { chatKeys } from '../chat/hooks/useChat';
import { eventKeys } from './hooks/useEvents';
import { registerSubscriptionExecutors } from './outbox';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

jest.mock('../../shared/offline/outbox', () => ({
  ...jest.requireActual('../../shared/offline/outbox'),
  registerExecutor: jest.fn(),
}));

const AT = '2099-07-02T09:30:00.000Z';

let fetchSpy: jest.SpyInstance;
let answer: (request: Request) => Response;

function entry(kind: string): OutboxEntry {
  return {
    id: 1,
    userId: 'u1',
    kind,
    resourceKey: launchEvent.id,
    payload: { event_id: launchEvent.id },
    idempotencyKey: null,
    clientUpdatedAt: AT,
    status: 'sending',
    errorCode: null,
    attempts: 0,
    createdAt: AT,
  };
}

/** The executor registered for `kind`. */
function executor(kind: string): OutboxExecutor {
  const call = jest.mocked(registerExecutor).mock.calls.find(([registered]) => registered === kind);
  expect(call).toBeDefined();
  return call![1];
}

const sent = () => fetchSpy.mock.calls.map(([input]) => input as Request);

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  answer = () => new Response(null, { status: 204 });
  fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input) => answer(input as Request));
  registerSubscriptionExecutors();
});

afterEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('registerSubscriptionExecutors (TG-66)', () => {
  it.each([
    ['subscription.subscribe', 'PUT'],
    ['subscription.unsubscribe', 'DELETE'],
  ])('%s sends a %s to the subscription of the kept event', async (kind, method) => {
    await executor(kind).send(entry(kind));

    const [request] = sent();
    expect(request!.method).toBe(method);
    expect(new URL(request!.url).pathname).toBe(`/api/events/${launchEvent.id}/subscription`);
    expect(request!.headers.get('Authorization')).toBe('Bearer access-1');
  });

  it('rejects with the AppError of the server, for the engine to decide', async () => {
    answer = () => problemResponse(404, 'EVENT_NOT_FOUND');

    const error = await executor('subscription.subscribe')
      .send(entry('subscription.subscribe'))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'EVENT_NOT_FOUND' });
  });

  it.each(['subscription.subscribe', 'subscription.unsubscribe'])(
    '%s invalidates the subscriptions, the rooms of the chat and the achievements, like the hook',
    (kind) => {
      expect(executor(kind).invalidates(entry(kind))).toEqual([
        eventKeys.subscriptions(),
        chatKeys.rooms,
        achievementKeys.mine(),
      ]);
    },
  );
});
