import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { readingMaxWidth, useTheme } from '../../../shared/theme';
import { GlassPanel, QuietButton } from '../../../shared/ui';
import type { MyResult } from '../model/minigame';

interface Props {
  kind: 'challenge' | 'result';
  /** The challenge message was sent by the session (who challenged). */
  mine: boolean;
  /** Name of the other participant of the conversation. */
  name: string;
  /** Once both have played: who won and the scores, from the reader's side (criterion 3). */
  result?: MyResult;
  /** Questions of the round, for the scores. */
  total?: number;
  onOpen: () => void;
}

/**
 * A minigame message in the direct chat (TG-97), as a card with its text in the language of the
 * app and from the reader's side; the server's text is for the push notification.
 */
export function MinigameChallengeCard({ kind, mine, name, result, total, onOpen }: Props) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  let text = t('minigame.card.result', { name });
  let scores: string | null = null;
  if (kind === 'challenge')
    text = mine
      ? t('minigame.card.challengeMine', { name })
      : t('minigame.card.challengeTheirs', { name });
  else if (result) {
    text = {
      won: t('minigame.result.won'),
      lost: t('minigame.result.lost', { name }),
      draw: t('minigame.result.draw'),
    }[result.outcome];
    scores = t('minigame.result.scores', {
      mine: result.myScore,
      other: result.otherScore,
      name,
      total,
    });
  }
  const action = kind === 'challenge' ? t('minigame.card.open') : t('minigame.card.seeResult');
  const label = scores ? `${action}. ${text} ${scores}` : `${action}. ${text}`;

  return (
    <View style={[styles.row, { maxWidth: readingMaxWidth }]} testID="minigame-card">
      <GlassPanel>
        <View style={{ gap: spacing.sm, alignItems: 'center' }}>
          <Text style={[typography.body, { color: colors.text.primary, textAlign: 'center' }]}>
            {text}
          </Text>
          {scores ? (
            <Text style={[typography.body, { color: colors.text.primary, textAlign: 'center' }]}>
              {scores}
            </Text>
          ) : null}
          <QuietButton label={action} accessibilityLabel={label} onPress={onOpen} />
        </View>
      </GlassPanel>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { width: '100%', alignSelf: 'center' },
});
