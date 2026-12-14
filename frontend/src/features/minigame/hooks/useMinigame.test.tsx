import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '../../../shared/errors';
import { achievementKeys } from '../../achievements/hooks/useMyAchievements';
import { answerRound, type RoundOutcome } from '../api/minigame';
import { minigameKeys, useAnswerRound } from './useMinigame';

jest.mock('../api/minigame', () => ({
  ...jest.requireActual('../api/minigame'),
  answerRound: jest.fn(),
}));

const answerMock = jest.mocked(answerRound);
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
});

afterEach(() => {
  client.clear();
  jest.clearAllMocks();
});

describe('useAnswerRound (TG-862)', () => {
  it('reads the challenge and the achievements again once played', async () => {
    answerMock.mockResolvedValue({} as RoundOutcome);
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useAnswerRound('challenge-1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync([0, 1, null]);
    });

    expect(answerMock).toHaveBeenCalledWith('challenge-1', [0, 1, null]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: minigameKeys.challenge('challenge-1') });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: achievementKeys.mine() });
  });

  it('leaves the achievements alone when the round is not stored', async () => {
    answerMock.mockRejectedValue(
      new AppError({ kind: 'http', code: 'ROUND_EXPIRED', status: 409, retryable: false }),
    );
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useAnswerRound('challenge-1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync([0]).catch(() => undefined);
    });

    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: achievementKeys.mine() });
  });
});
