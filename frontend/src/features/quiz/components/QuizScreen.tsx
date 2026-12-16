import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { errorMessage } from '../../../shared/errors';
import { DEFAULT_LANGUAGE, type Language, SUPPORTED_LANGUAGES } from '../../../shared/i18n';
import { SkyBackground, TopBar } from '../../../shared/ui';
import { useQueuedAnswer } from '../hooks/useQueuedAnswer';
import { QUESTION_CHANGED_CODES, useAnswerQuiz, useQuizToday } from '../hooks/useQuiz';
import { QuizQuestionView } from './QuizQuestionView';
import { QuizResultView } from './QuizResultView';
import { QuizStatus } from './QuizStatus';

function appLanguage(code: string): Language {
  return SUPPORTED_LANGUAGES.find((language) => language === code) ?? DEFAULT_LANGUAGE;
}

/**
 * Daily quiz screen (TG-61): the question, or the result once answered. It asks for the
 * question in the language of the app. Retrying after an error shows the loading state again.
 * The back button is on top, in the TopBar, as on the rest of the screens and in every state
 * (issue #665).
 */
export function QuizScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const lang = appLanguage(i18n.language);
  const { data, error, isFetching, refetch } = useQuizToday(lang);
  const answer = useAnswerQuiz(lang);
  const sendError = answer.error;
  const questionChanged = sendError !== null && QUESTION_CHANGED_CODES.has(sendError.code);
  // Kept in the outbox (TG-66): the result comes once it is sent. Only for its own question: a new
  // one (new UTC day) can be answered.
  const queuedOption = useQueuedAnswer(data?.question_id);
  const savedForLater =
    queuedOption !== null ||
    (answer.isSuccess && answer.data === null && answer.variables.questionId === data?.question_id);
  // `answer.isPending` only changes on the next render: a second press before it would send
  // the answer again (TG-653). The ref blocks it at once and lets it go when the answer settles.
  const sending = useRef(false);
  const [barBottom, setBarBottom] = useState(0);

  function submit(date: string, questionId: string, chosenOption: number) {
    if (sending.current) return;
    sending.current = true;
    answer.mutate(
      { date, questionId, chosenOption },
      {
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  }

  function goBack() {
    // Opened from a link there is nowhere to go back to: go home instead.
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  let content;
  if (error && !isFetching) {
    // Also when there is an older question in the cache: a failed reload (after
    // QUIZ_ALREADY_ANSWERED, QUIZ_EXPIRED or QUIZ_QUESTION_MISMATCH, or a new day) must
    // not leave it on screen as if it were current.
    const onRetry = error.retryable ? () => void refetch() : undefined;
    content = <QuizStatus state="error" code={error.code} onRetry={onRetry} />;
  } else if (data?.result) {
    content = <QuizResultView question={data} result={data.result} topInset={barBottom} />;
  } else if (data) {
    content = (
      <QuizQuestionView
        // A new question (new day) starts with no option chosen.
        key={data.question_id}
        question={data}
        sending={answer.isPending}
        saved={savedForLater}
        savedOption={queuedOption}
        topInset={barBottom}
        onSubmit={(chosenOption) => submit(data.date, data.question_id, chosenOption)}
        notice={
          questionChanged
            ? t('quiz.questionChanged')
            : savedForLater
              ? t('offline.quizSaved')
              : undefined
        }
        error={
          sendError && !questionChanged && sendError.code !== 'QUIZ_ALREADY_ANSWERED'
            ? errorMessage(t, sendError.code, true)
            : undefined
        }
      />
    );
  } else {
    content = <QuizStatus state="loading" />;
  }

  return (
    <SkyBackground>
      {/* First in the tree so the reading and Tab order match the visual one (WCAG 1.3.2, 2.4.3). */}
      <TopBar
        title={t('quiz.title')}
        testID="quiz-top-bar"
        onBack={goBack}
        onLayout={setBarBottom}
      />
      {content}
    </SkyBackground>
  );
}
