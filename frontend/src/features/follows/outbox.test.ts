// TG-62 (PR 3): the executor of the follows sends what the outbox kept with the same API functions.
import { problemResponse } from '../../../__mocks__/apod';
import { AppError } from '../../shared/errors';
import {
  type OutboxEntry,
  type OutboxExecutor,
  registerExecutor,
} from '../../shared/offline/outbox';
import { achievementKeys } from '../achievements/hooks/useMyAchievements';
import { saveTokens } from '../auth/tokenStorage';
import { publicUserKeys } from '../profile/hooks/usePublicUser';
import { registerFollowExecutors } from './outbox';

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

const AT = '2026-12-09T09:30:00.000Z';
const USER_ID = '01a19288-a3f6-7576-a37b-8926ca81b9aa';

let fetchSpy: jest.SpyInstance;
let answer: (request: Request) => Response;

function entry(following: boolean): OutboxEntry {
  return {
    id: 1,
    userId: 'u1',
    kind: 'follow.set',
    resourceKey: `user:${USER_ID}`,
    payload: { user_id: USER_ID, following, display_name: 'Marta Vidal' },
    idempotencyKey: null,
    clientUpdatedAt: AT,
    status: 'sending',
    errorCode: null,
    attempts: 0,
    createdAt: AT,
  };
}

function executor(): OutboxExecutor {
  const call = jest.mocked(registerExecutor).mock.calls.find(([kind]) => kind === 'follow.set');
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
  registerFollowExecutors();
});

afterEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('registerFollowExecutors (TG-62)', () => {
  it('registers a single kind: follow.set', () => {
    expect(jest.mocked(registerExecutor).mock.calls.map(([kind]) => kind)).toEqual(['follow.set']);
  });

  it.each([
    [true, 'POST'],
    [false, 'DELETE'],
  ])(
    'with following %s it sends a %s to the follow of the kept user',
    async (following, method) => {
      await executor().send(entry(following));

      const [request] = sent();
      expect(sent()).toHaveLength(1);
      expect(request!.method).toBe(method);
      expect(new URL(request!.url).pathname).toBe(`/api/users/${USER_ID}/follow`);
      expect(request!.headers.get('Authorization')).toBe('Bearer access-1');
    },
  );

  it.each([
    [404, 'USER_NOT_FOUND'],
    [422, 'CANNOT_FOLLOW_SELF'],
  ])('rejects with the AppError of a %i, for the engine to decide', async (status, code) => {
    answer = () => problemResponse(status, code);

    const error = await executor()
      .send(entry(true))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code, retryable: false });
  });

  it('invalidates the own follows, the public profile of that user, the achievements and the lists of followers (TG-62 fix 9)', () => {
    const keys = executor().invalidates(entry(true));

    expect(keys).toHaveLength(4);
    expect(keys).toEqual(
      expect.arrayContaining([
        ['follows', 'me'],
        publicUserKeys.one(USER_ID),
        achievementKeys.mine(),
        ['follows', 'list'],
      ]),
    );
  });

  it('has no maxAttempts: a retryable failure keeps it pending', () => {
    expect(executor().maxAttempts).toBeUndefined();
  });
});
