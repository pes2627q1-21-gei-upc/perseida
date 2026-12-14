import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { type Theme, useTheme } from '../../../shared/theme';
import { GlassPanel, QuietButton } from '../../../shared/ui';

/**
 * The live connection ended and does not open again by itself, so the list of chats no longer
 * keeps itself up to date until the person reconnects (TG-865). The text is a polite live region,
 * and is announced on iOS (WCAG 4.1.3).
 */
export function ConnectionClosedNotice({ onReconnect }: { onReconnect: () => void }) {
  const { t } = useTranslation();
  const styles = createStyles(useTheme());
  const message = t('chat.room.connection.closed');
  useAnnounceOnIos(message);

  return (
    <GlassPanel>
      <View style={styles.content}>
        <Text accessibilityLiveRegion="polite" style={styles.text}>
          {message}
        </Text>
        <QuietButton label={t('chat.room.reconnect')} onPress={onReconnect} />
      </View>
    </GlassPanel>
  );
}

// Purely visual styles, all from theme tokens. They are left out of mutation testing on
// purpose (convencions/testing.md, «Mutation testing»).
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    content: { gap: spacing.md },
    text: { ...typography.body, color: colors.text.primary },
  });
}
// Stryker restore all
