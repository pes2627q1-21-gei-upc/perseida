// TG-66: the executor of the quiz sends the kept answer and puts the result in the cache.
import { jsonResponse, problemResponse } from '../../../__mocks__/apod';
import { QUIZ_DATE, quizQuestion, rightResult } from '../../../__mocks__/quiz';
import { queryClient } from '../../shared/api/queryClient';
import { AppError } from '../../shared/errors';
import {
  type OutboxEntry,
  type OutboxExecutor,
  registerExecutor,
} from '../../shared/offline/outbox';
import { achievementKeys } from '../achievements/hooks/useMyAchievements';
import { saveTokens } from '../auth/tokenStorage';
import { quizKeys } from './hooks/useQuiz';
import { registerQuizExecutors } from './outbox';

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

const entry: OutboxEntry = {
  id: 1,
  userId: 'u1',
  kind: 'quiz.answer',
  resourceKey: null,
  payload: { lang: 'ca', date: QUIZ_DATE, questionId: quizQuestion.question_id, chosenOption: 1 },
  idempotencyKey: null,
  clientUpdatedAt: AT,
  status: 'sending',
  errorCode: null,
  attempts: 0,
  createdAt: AT,
};

function executor(): OutboxExecutor {
  const call = jest
    .mocked(registerExecutor)
    .mock.calls.find(([registered]) => registered === 'quiz.answer');
  expect(call).toBeDefined();
  return call![1];
}

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  answer = () => jsonResponse(rightResult, 201);
  fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input) => answer(input as Request));
  queryClient.setQueryData(quizKeys.today('ca'), quizQuestion);
  registerQuizExecutors();
});

afterEach(() => {
  queryClient.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('registerQuizExecutors (TG-66)', () => {
  it('quiz.answer sends the kept answer in its language and puts the result in the question', async () => {
    await executor().send(entry);

    const [request] = fetchSpy.mock.calls.map(([input]) => input as Request);
    const url = new URL(request!.url);
    expect(request!.method).toBe('POST');
    expect(url.pathname).toBe('/api/quiz/today/answer');
    expect(url.searchParams.get('lang')).toBe('ca');
    expect(await request!.json()).toEqual({
      date: QUIZ_DATE,
      question_id: quizQuestion.question_id,
      chosen_option: 1,
    });
    expect(queryClient.getQueryData(quizKeys.today('ca'))).toEqual({
      ...quizQuestion,
      result: rightResult,
    });
  });

  it('marks the question in the other languages stale once it is sent, like the hook', async () => {
    queryClient.setQueryData(quizKeys.today('es'), { ...quizQuestion, language: 'es' });

    await executor().send(entry);
    for (const queryKey of executor().invalidates(entry)) {
      await queryClient.invalidateQueries({ queryKey });
    }

    expect(queryClient.getQueryState(quizKeys.today('es'))?.isInvalidated).toBe(true);
  });

  it.each(['QUIZ_EXPIRED', 'QUIZ_ALREADY_ANSWERED', 'QUIZ_QUESTION_MISMATCH'])(
    'rejects with %s, for the engine to keep it failed, and loads the quiz again',
    async (code) => {
      answer = () => problemResponse(409, code);

      const error = await executor()
        .send(entry)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code });
      expect(queryClient.getQueryState(quizKeys.today('ca'))?.isInvalidated).toBe(true);
    },
  );

  it('keeps the question as it was after any other error', async () => {
    answer = () => problemResponse(503, 'SESSION_UNAVAILABLE');

    await executor()
      .send(entry)
      .catch(() => undefined);

    expect(queryClient.getQueryData(quizKeys.today('ca'))).toEqual(quizQuestion);
    expect(queryClient.getQueryState(quizKeys.today('ca'))?.isInvalidated).toBe(false);
  });
});

describe('quiz.answer, what it marks stale (TG-66, review of the PR 3)', () => {
  it('invalidates the question in the other languages only, not in the one of the answer', () => {
    expect(executor().invalidates(entry)).toEqual([
      quizKeys.today('es'),
      quizKeys.today('en'),
      achievementKeys.mine(),
    ]);
  });

  it('another error invalidates the question in no language', async () => {
    queryClient.setQueryData(quizKeys.today('es'), { ...quizQuestion, language: 'es' });
    answer = () => problemResponse(503, 'SESSION_UNAVAILABLE');

    await executor()
      .send(entry)
      .catch(() => undefined);

    expect(queryClient.getQueryState(quizKeys.today('ca'))?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(quizKeys.today('es'))?.isInvalidated).toBe(false);
  });
});
