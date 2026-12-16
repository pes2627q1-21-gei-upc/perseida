import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { offlineAware } from '../../../shared/api/offlineAware';
import type { AppError } from '../../../shared/errors';
import type { Language } from '../../../shared/i18n';
import { sendOrQueue } from '../../offline/sendOrQueue';
import {
  answerQuizToday,
  getQuizToday,
  type QuizAnswer,
  type QuizResult,
  type QuizToday,
} from '../api/quiz';
import { achievementKeys } from '../../achievements/hooks/useMyAchievements';

export const quizKeys = {
  all: ['quiz'] as const,
  today: (lang: Language) => [...quizKeys.all, 'today', lang] as const,
};

/** The question changed on the server (new UTC day): the screen loads the new one. */
export const QUESTION_CHANGED_CODES: ReadonlySet<string> = new Set([
  'QUIZ_EXPIRED',
  'QUIZ_QUESTION_MISMATCH',
]);

/** After these errors the cached question is out of date and is loaded again. */
export const RELOAD_CODES: ReadonlySet<string> = new Set([
  ...QUESTION_CHANGED_CODES,
  'QUIZ_ALREADY_ANSWERED',
]);

const FIVE_MINUTES_MS = 5 * 60 * 1000;

/** A little after midnight, so the server is surely on the new day too. */
const NEW_DAY_MARGIN_MS = 1000;

/** Milliseconds from `now` to the next midnight UTC, when the question changes. */
export function msUntilNextUtcDay(now: number = Date.now()): number {
  const day = new Date(now);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + 1) - now;
}

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Today's question in `lang`; online only. It changes once a day (UTC), so with the screen
 * open it is asked again just after midnight, and when the app comes back to the
 * foreground on another day (timers do not run in the background).
 */
export function useQuizToday(lang: Language) {
  const query = offlineAware(
    useQuery<QuizToday, AppError>({
      queryKey: quizKeys.today(lang),
      queryFn: () => getQuizToday(lang),
      staleTime: FIVE_MINUTES_MS,
      // One retry, and only when the error is transient (network, 408, 429, 5xx).
      retry: (failureCount, error) => failureCount < 1 && error.retryable,
      refetchInterval: () => msUntilNextUtcDay() + NEW_DAY_MARGIN_MS,
    }),
  );
  const { data, refetch } = query;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && data && data.date !== utcToday()) void refetch();
    });
    return () => subscription.remove();
  }, [data, refetch]);

  return query;
}

/**
 * Sends the answer. On success the result goes into the cached question, so the screen
 * shows it without a new request; the other languages are marked stale. After
 * QUIZ_EXPIRED, QUIZ_QUESTION_MISMATCH or QUIZ_ALREADY_ANSWERED the question is reloaded.
 * Without connection, or when the call fails for the network, the answer goes to the outbox and
 * resolves null (TG-66): the result comes when the outbox sends it, and the screen says so.
 */
export function useAnswerQuiz(lang: Language) {
  const client = useQueryClient();
  return useMutation<QuizResult | null, AppError, QuizAnswer>({
    // Also offline: then it goes to the outbox instead of waiting paused.
    networkMode: 'always',
    mutationFn: (answer) =>
      sendOrQueue(
        client,
        { kind: 'quiz.answer', resourceKey: answer.questionId, payload: { lang, ...answer } },
        () => answerQuizToday(lang, answer),
        false,
      ),
    onSuccess: (result) => {
      if (result === null) return;
      client.setQueryData<QuizToday>(quizKeys.today(lang), (today) =>
        today ? { ...today, result } : today,
      );
      void client.invalidateQueries({
        queryKey: quizKeys.all,
        predicate: (query) => query.queryKey[2] !== lang,
      });
      // The quiz fites count it now: the profile, still mounted, reads them again (TG-862).
      void client.invalidateQueries({ queryKey: achievementKeys.mine() });
    },
    onError: (error) => {
      if (RELOAD_CODES.has(error.code)) void client.invalidateQueries({ queryKey: quizKeys.all });
    },
  });
}
