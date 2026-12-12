import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel } from '../../../shared/ui';
import { QuizOption } from '../../quiz/components/QuizOption';
import { QuizAlert, QuizPage } from '../../quiz/components/QuizPage';
import type { StartedRound } from '../hooks/useMinigame';
import { localDeadline } from '../model/minigame';
import { MinigameTimer } from './MinigameTimer';

interface Props {
  round: StartedRound;
  /** The answers are on their way: nothing can be changed. */
  sending: boolean;
  onSubmit: (answers: (number | null)[]) => void;
  topInset: number;
  /** Translated text of the last failed send; the answers stay to send them again. */
  error?: string;
}

/**
 * The round, one question at a time (TG-97). With a time limit, the countdown sends what is
 * answered when it ends; the server scores late answers as 0 anyway.
 */
export function MinigameRound({ round, sending, onSubmit, topInset, error }: Props) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const total = round.questions.length;
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>(() => Array(total).fill(null));
  // Ended by the last question or by the clock: after that only a retry sends again.
  const [finished, setFinished] = useState(false);
  const answersRef = useRef(answers);
  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);
  const question = round.questions[index];
  const chosen = answers[index];
  const last = index === total - 1;

  function finish() {
    if (finished) return;
    setFinished(true);
    onSubmit(answersRef.current);
  }

  function choose(option: number) {
    setAnswers((current) =>
      current.map((value, position) => (position === index ? option : value)),
    );
  }

  return (
    <QuizPage topInset={topInset}>
      {round.seconds_left !== null ? (
        <MinigameTimer
          deadlineAt={localDeadline(round.seconds_left, round.receivedAt)}
          onTimeUp={finish}
        />
      ) : (
        <Text style={[typography.caption, { color: colors.text.primary, textAlign: 'center' }]}>
          {t('minigame.round.untimed')}
        </Text>
      )}

      <GlassPanel>
        <View style={{ gap: spacing.md }}>
          <Text
            accessibilityRole="header"
            style={[typography.caption, { color: colors.text.primary }]}
          >
            {t('minigame.round.progress', { current: index + 1, total })}
          </Text>
          <Text style={[typography.bodyStrong, { color: colors.text.primary }]}>
            {question.statement}
          </Text>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t('minigame.round.optionsLabel')}
            style={{ gap: spacing.sm }}
          >
            {question.options.map((option, position) => (
              <QuizOption
                key={`${index}-${position}`}
                label={option}
                selected={chosen === position}
                disabled={sending || finished}
                onPress={() => choose(position)}
              />
            ))}
          </View>
        </View>
      </GlassPanel>

      {error ? <QuizAlert message={error} /> : null}

      {finished ? (
        // Sent: the button stays busy; after a failed send it sends the same answers again.
        <GelButton
          label={error ? t('minigame.round.resend') : t('minigame.round.finish')}
          disabled={!error}
          busy={sending}
          onPress={() => onSubmit(answersRef.current)}
        />
      ) : (
        <GelButton
          label={last ? t('minigame.round.finish') : t('minigame.round.next')}
          disabled={chosen === null}
          busy={sending}
          onPress={() => (last ? finish() : setIndex(index + 1))}
        />
      )}
    </QuizPage>
  );
}
