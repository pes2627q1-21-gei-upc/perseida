import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { useTheme } from '../../../shared/theme';
import { GlassPanel } from '../../../shared/ui';
import type { MyResult } from '../model/minigame';

interface Props {
  result: MyResult;
  /** Name of the other player. */
  name: string;
  total: number;
}

/** Who won the challenge and with what scores, from the session's side (TG-97). */
export function MinigameResult({ result, name, total }: Props) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const headline = {
    won: t('minigame.result.won'),
    lost: t('minigame.result.lost', { name }),
    draw: t('minigame.result.draw'),
  }[result.outcome];

  return (
    <GlassPanel>
      <View style={{ gap: spacing.sm }} testID="minigame-result">
        <Text
          accessibilityRole="header"
          style={[typography.headline, { color: colors.text.primary }]}
        >
          {headline}
        </Text>
        <Text style={[typography.body, { color: colors.text.primary }]}>
          {t('minigame.result.scores', {
            mine: result.myScore,
            other: result.otherScore,
            name,
            total,
          })}
        </Text>
        {result.otherUntimed ? (
          <Text style={[typography.caption, { color: colors.text.primary }]}>
            {t('minigame.result.otherUntimed', { name })}
          </Text>
        ) : null}
      </View>
    </GlassPanel>
  );
}
