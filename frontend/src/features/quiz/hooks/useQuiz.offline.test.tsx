// TG-66 criteria 2, 3 and 4: the answer to the quiz without connection goes to the outbox.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse } from '../../../../__mocks__/apod';
import { mockUserProfile } from '../../../../__mocks__/profile';
import { QUIZ_DATE, quizQuestion, rightResult } from '../../../../__mocks__/quiz';
import { enqueue } from '../../../shared/offline/outbox';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import { quizKeys, useAnswerQuiz } from './useQuiz';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

// The engine has its own tests: here only what the hook hands it is checked.
jest.mock('../../../shared/offline/outbox', () => ({
  ...jest.requireActual('../../../shared/offline/outbox'),
  enqueue: jest.fn(async () => null),
}));

const USER_ID = mockUserProfile.id;
const answer = { date: QUIZ_DATE, questionId: quizQuestion.question_id, chosenOption: 1 };
const operation = {
  kind: 'quiz.answer',
  // Kept under its question, so the screen finds it again (TG-66).
  resourceKey: quizQuestion.question_id,
  payload: { lang: 'ca', ...answer },
};

let client: QueryClient;
let fetchSpy: jest.SpyInstance;
let respond: (request: Request) => Response | Promise<Response>;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const enqueued = () => jest.mocked(enqueue).mock.calls;

beforeEach(async () => {
  client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 }, mutations: { gcTime: Infinity } },
  });
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  client.setQueryData(quizKeys.today('ca'), quizQuestion);
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  respond = () => jsonResponse(rightResult, 201);
  fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input) => respond(input as Request));
});

afterEach(async () => {
  onlineManager.setOnline(true);
  client.clear();
  await clearTokens();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('useAnswerQuiz without connection (TG-66)', () => {
  it('online, sends the answer to the API and queues nothing', async () => {
    const { result } = await renderHook(() => useAnswerQuiz('ca'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(answer);
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('offline, queues a quiz.answer with the date and the question, and calls no API', async () => {
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useAnswerQuiz('ca'), { wrapper });

    await act(async () => {
      result.current.mutate(answer);
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    const [userId, queued] = enqueued()[0]!;
    expect(userId).toBe(USER_ID);
    expect(queued).toMatchObject(operation);
    // The result comes when the outbox sends it: until then the question stays as it was.
    expect(client.getQueryData(quizKeys.today('ca'))).toEqual(quizQuestion);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('online, queues it when the call fails for the network', async () => {
    respond = () => {
      throw new TypeError('Network request failed');
    };
    const { result } = await renderHook(() => useAnswerQuiz('ca'), { wrapper });

    await act(async () => {
      result.current.mutate(answer);
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    expect(enqueued()[0]![1]).toMatchObject(operation);
  });
});
