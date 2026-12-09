import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { readingMaxWidth, useTheme } from '../../../shared/theme';
import { GlassPanel, QuietButton } from '../../../shared/ui';

interface Props {
  kind: 'challenge' | 'result';
  /** The challenge message was sent by the session (who challenged). */
  mine: boolean;
  /** Name of the other participant of the conversation. */
  name: string;
  onOpen: () => void;
}

/**
 * A minigame message in the direct chat (TG-97), as a card with its text in the language of the
 * app and from the reader's side; the server's text is for the push notification.
 */
export function MinigameChallengeCard({ kind, mine, name, onOpen }: Props) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  let text = t('minigame.card.result', { name });
  if (kind === 'challenge')
    text = mine
      ? t('minigame.card.challengeMine', { name })
      : t('minigame.card.challengeTheirs', { name });
  const action = kind === 'challenge' ? t('minigame.card.open') : t('minigame.card.seeResult');

  return (
    <View style={[styles.row, { maxWidth: readingMaxWidth }]} testID="minigame-card">
      <GlassPanel>
        <View style={{ gap: spacing.sm, alignItems: 'center' }}>
          <Text style={[typography.body, { color: colors.text.primary, textAlign: 'center' }]}>
            {text}
          </Text>
          <QuietButton label={action} accessibilityLabel={`${action}. ${text}`} onPress={onOpen} />
        </View>
      </GlassPanel>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { width: '100%', alignSelf: 'center' },
});
