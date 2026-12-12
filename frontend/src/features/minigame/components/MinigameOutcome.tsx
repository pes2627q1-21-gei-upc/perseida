import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { useTheme } from '../../../shared/theme';
import { GlassPanel } from '../../../shared/ui';
import type { RoundOutcome } from '../api/minigame';

interface Props {
  outcome: RoundOutcome;
  total: number;
}

/**
 * The session's score right after playing, and its personal record (TG-97). Scored by the
 * server only: the app does not count the answers again (review of PR #285).
 */
export function MinigameOutcome({ outcome, total }: Props) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const text = [typography.body, { color: colors.text.primary }];
  const score = t('minigame.outcome.score', { score: outcome.score, total });
  const timedOut = outcome.timed_out ? t('minigame.outcome.timedOut') : null;
  let record: string | null = null;
  if (outcome.record_beaten) record = t('minigame.outcome.record');
  else if (outcome.best_score !== null)
    record = t('minigame.outcome.best', { score: outcome.best_score, total });
  // Android reads the live region; iOS needs the announcement (WCAG 4.1.3).
  useAnnounceOnIos([`${score}.`, timedOut, record].filter(Boolean).join(' '));

  return (
    <GlassPanel>
      <View style={{ gap: spacing.sm }} testID="minigame-outcome">
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          style={[typography.headline, { color: colors.text.primary }]}
        >
          {score}
        </Text>
        {timedOut ? <Text style={text}>{timedOut}</Text> : null}
        {record ? (
          <Text
            style={
              outcome.record_beaten ? [typography.bodyStrong, { color: colors.text.primary }] : text
            }
          >
            {record}
          </Text>
        ) : null}
      </View>
    </GlassPanel>
  );
}
