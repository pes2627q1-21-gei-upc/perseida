import { jsonResponse } from '../../../../__mocks__/apod';
import { CHALLENGE_ID, OTHER, outcome, round, toPlay } from '../../../../__mocks__/minigame';
import { AppError } from '../../../shared/errors';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import { answerRound, createChallenge, getChallenge, startRound } from './minigame';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

function mockFetch(body: unknown, status = 200) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(body, status));
}

function sent(spy: jest.SpyInstance): Request {
  return spy.mock.calls[0][0] as Request;
}

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(async () => {
  await clearTokens();
  jest.restoreAllMocks();
});

describe('minigame API (TG-97)', () => {
  it('creates a challenge to the other user, with the session', async () => {
    const spy = mockFetch(toPlay, 201);

    await expect(createChallenge(OTHER)).resolves.toEqual(toPlay);

    const request = sent(spy);
    expect(request.method).toBe('POST');
    expect(request.url).toBe('http://api.test/api/minigame/challenges');
    expect(request.headers.get('Authorization')).toBe('Bearer access-1');
    expect(await request.json()).toEqual({ opponent_id: OTHER });
  });

  it('reads a challenge', async () => {
    const spy = mockFetch(toPlay);

    await expect(getChallenge(CHALLENGE_ID)).resolves.toEqual(toPlay);

    expect(sent(spy).method).toBe('GET');
    expect(sent(spy).url).toBe(`http://api.test/api/minigame/challenges/${CHALLENGE_ID}`);
  });

  it('asks for the round in the language of the app, with or without time limit', async () => {
    const spy = mockFetch(round(null));

    await expect(startRound(CHALLENGE_ID, 'es', true)).resolves.toEqual(round(null));

    const request = sent(spy);
    expect(request.method).toBe('POST');
    expect(request.url).toBe(
      `http://api.test/api/minigame/challenges/${CHALLENGE_ID}/round?lang=es`,
    );
    expect(await request.json()).toEqual({ untimed: true });
  });

  it('sends the answers, null for the unanswered ones', async () => {
    const spy = mockFetch(outcome);
    const answers = [0, null, 1, 2, 3, 0, 1, 2, 3, null];

    await expect(answerRound(CHALLENGE_ID, answers)).resolves.toEqual(outcome);

    const request = sent(spy);
    expect(request.url).toBe(`http://api.test/api/minigame/challenges/${CHALLENGE_ID}/answers`);
    expect(await request.json()).toEqual({ answers });
  });

  it('rejects with a non-retryable AppError when a 2xx comes without a body', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(null, { status: 200 }));

    const failure = await getChallenge(CHALLENGE_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'INVALID_RESPONSE', retryable: false });
  });
});
