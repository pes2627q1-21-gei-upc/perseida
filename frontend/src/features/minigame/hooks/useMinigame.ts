import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import type { Language } from '../../../shared/i18n';
import {
  answerRound,
  type Challenge,
  createChallenge,
  getChallenge,
  type Round,
  type RoundOutcome,
  startRound,
} from '../api/minigame';
import { achievementKeys } from '../../achievements/hooks/useMyAchievements';

export const minigameKeys = {
  all: ['minigame'] as const,
  challenge: (id: string) => [...minigameKeys.all, 'challenge', id] as const,
};

/** One retry, and only when the error is transient (network, 408, 429, 5xx). */
function retryOnce(failureCount: number, error: AppError): boolean {
  return failureCount < 1 && error.retryable;
}

/** A challenge as the session sees it (TG-97). Always asked again on opening: the other may have played. */
export function useChallenge(challengeId: string) {
  return useQuery<Challenge, AppError>({
    queryKey: minigameKeys.challenge(challengeId),
    queryFn: () => getChallenge(challengeId),
    staleTime: 0,
    retry: retryOnce,
  });
}

/** Creates a challenge; the new one goes into the cache so the game opens without a request. */
export function useCreateChallenge() {
  const client = useQueryClient();
  return useMutation<Challenge, AppError, string>({
    mutationFn: createChallenge,
    onSuccess: (challenge) => {
      client.setQueryData(minigameKeys.challenge(challenge.id), challenge);
    },
  });
}

/** A round with the local instant it arrived, from which its countdown runs (review of PR #285). */
export type StartedRound = Round & { receivedAt: number };

export function useStartRound(challengeId: string, lang: Language) {
  return useMutation<StartedRound, AppError, { untimed: boolean }>({
    mutationFn: async ({ untimed }) => ({
      ...(await startRound(challengeId, lang, untimed)),
      receivedAt: Date.now(),
    }),
  });
}

/** Sends the answers; afterwards the challenge is read again, with the session's score. */
export function useAnswerRound(challengeId: string) {
  const client = useQueryClient();
  return useMutation<RoundOutcome, AppError, (number | null)[]>({
    mutationFn: (answers) => answerRound(challengeId, answers),
    // A round played counts for the minigame fites (TG-862).
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: achievementKeys.mine() });
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: minigameKeys.challenge(challengeId) });
    },
  });
}
