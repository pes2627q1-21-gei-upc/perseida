import { queryClient } from '../../shared/api/queryClient';
import { isAppError } from '../../shared/errors';
import { type Language, SUPPORTED_LANGUAGES } from '../../shared/i18n';
import { registerExecutor } from '../../shared/offline/outbox';
import { achievementKeys } from '../achievements/hooks/useMyAchievements';
import { answerQuizToday, type QuizAnswer, type QuizToday } from './api/quiz';
import { quizKeys, RELOAD_CODES } from './hooks/useQuiz';

/**
 * TG-66: the answer the outbox kept is sent in its language, and the result goes into the cached
 * question, like the hook. After QUIZ_EXPIRED, QUIZ_ALREADY_ANSWERED or QUIZ_QUESTION_MISMATCH the
 * quiz is loaded again and the error goes on, for the engine to keep it failed.
 */
export function registerQuizExecutors(): void {
  registerExecutor('quiz.answer', {
    send: async ({ payload }) => {
      const { lang, ...answer } = payload as unknown as QuizAnswer & { lang: Language };
      try {
        const result = await answerQuizToday(lang, answer);
        queryClient.setQueryData<QuizToday>(quizKeys.today(lang), (today) =>
          today ? { ...today, result } : today,
        );
      } catch (error) {
        if (isAppError(error) && RELOAD_CODES.has(error.code)) {
          void queryClient.invalidateQueries({ queryKey: quizKeys.all });
        }
        throw error;
      }
    },
    // The question in the other languages is stale, and so are the achievements (TG-862).
    invalidates: ({ payload }) => [
      ...SUPPORTED_LANGUAGES.filter((lang) => lang !== payload.lang).map(quizKeys.today),
      achievementKeys.mine(),
    ],
  });
}
