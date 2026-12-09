import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel } from '../../../shared/ui';
import type { QuizToday } from '../api/quiz';
import { QuizOption } from './QuizOption';
import { QuizAlert, QuizPage } from './QuizPage';

interface Props {
  question: QuizToday;
  /** The answer is being sent: options and button ignore taps (criterion 3). */
  sending: boolean;
  onSubmit: (chosenOption: number) => void;
  /** Height the TopBar covers from the top. */
  topInset: number;
  /** Translated text of the last failed send, if any; the chosen option stays (criterion 7). */
  error?: string;
  /** Shown when the question changed while it was open (criterion 6). */
  notice?: string;
  /** The answer is kept to send later (TG-66): the chosen option stays and nothing can be sent. */
  saved?: boolean;
  /** The option of the saved answer, also when it was chosen before the screen opened. */
  savedOption?: number | null;
}

/** The question of the day: statement, 4 options and the send button (TG-61). */
export function QuizQuestionView({
  question,
  sending,
  onSubmit,
  topInset,
  error,
  notice,
  saved = false,
  savedOption = null,
}: Props) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const [chosen, setChosen] = useState<number | null>(null);

  return (
    // The TopBar already names the screen («Pregunta del dia»): no second header.
    <QuizPage topInset={topInset}>
      {notice ? <QuizAlert message={notice} /> : null}

      <GlassPanel>
        <View style={{ gap: spacing.md }}>
          <Text style={[typography.bodyStrong, { color: colors.text.primary }]}>
            {question.statement}
          </Text>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t('quiz.optionsLabel')}
            style={{ gap: spacing.sm }}
          >
            {question.options.map((option, position) => (
              <QuizOption
                key={position}
                testID={`quiz-option-${position}`}
                label={option}
                selected={(savedOption ?? chosen) === position}
                disabled={sending || saved}
                onPress={() => setChosen(position)}
              />
            ))}
          </View>
        </View>
      </GlassPanel>

      {error ? <QuizAlert message={error} /> : null}

      <GelButton
        testID="quiz-submit"
        label={t('quiz.submit')}
        accessibilityHint={t('quiz.submitHint')}
        disabled={chosen === null || saved}
        busy={sending}
        onPress={() => {
          if (chosen !== null) onSubmit(chosen);
        }}
      />
    </QuizPage>
  );
}
