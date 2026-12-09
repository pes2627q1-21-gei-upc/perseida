import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { useTheme } from '../../../shared/theme';
import { GlassPanel } from '../../../shared/ui';
import type { RoundOutcome } from '../api/minigame';
import { rightAnswers } from '../model/minigame';

interface Props {
  outcome: RoundOutcome;
  total: number;
}

/** The session's score right after playing, and its personal record (TG-97). */
export function MinigameOutcome({ outcome, total }: Props) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const text = [typography.body, { color: colors.text.primary }];

  return (
    <GlassPanel>
      <View style={{ gap: spacing.sm }} testID="minigame-outcome">
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          style={[typography.headline, { color: colors.text.primary }]}
        >
          {t('minigame.outcome.score', { score: outcome.score, total })}
        </Text>
        {outcome.timed_out ? (
          <Text style={text}>
            {t('minigame.outcome.timedOut', {
              right: rightAnswers(outcome.answers, outcome.correct_options),
            })}
          </Text>
        ) : null}
        {outcome.record_beaten ? (
          <Text style={[typography.bodyStrong, { color: colors.text.primary }]}>
            {t('minigame.outcome.record')}
          </Text>
        ) : outcome.best_score !== null ? (
          <Text style={text}>
            {t('minigame.outcome.best', { score: outcome.best_score, total })}
          </Text>
        ) : null}
      </View>
    </GlassPanel>
  );
}
