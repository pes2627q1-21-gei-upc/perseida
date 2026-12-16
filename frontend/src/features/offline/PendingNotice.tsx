import { router } from 'expo-router';
import { type ReactNode, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAnnounceOnIos } from '../../shared/a11y/useAnnounceOnIos';
import { subscribe } from '../../shared/offline/outbox';
import { useTheme } from '../../shared/theme';
import { GlassPanel, QuietButton } from '../../shared/ui';
import { showToast } from '../../shared/ui/Toast';
import { useOutboxEntries } from './useOutboxEntries';

interface Props {
  userId: string | undefined;
  /** The screens under the strip, which take no top inset while it is visible. */
  children?: ReactNode;
}

/**
 * Strip that counts what waits in the outbox and what failed, and opens its screen (TG-66). It
 * also warns of a conflict when it happens. The live region is always mounted (WCAG 4.1.3).
 */
export function PendingNotice({ userId, children }: Props) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const entries = useOutboxEntries(userId);

  const failed = entries.filter((entry) => entry.status === 'failed').length;
  const pending = entries.length - failed;
  const message = [
    pending > 0 && t('offline.pending.noticePending', { count: pending }),
    failed > 0 && t('offline.pending.noticeFailed', { count: failed }),
  ]
    .filter(Boolean)
    .join(' · ');
  useAnnounceOnIos(message || undefined);

  useEffect(
    () =>
      subscribe((event) => {
        if (event.type === 'stale') showToast(t('offline.conflict'));
      }),
    [t],
  );

  const visible = entries.length > 0;
  const statusTextStyle = [typography.body, { color: colors.text.primary }];

  return (
    <View style={children ? styles.root : undefined}>
      <View
        testID="pending-notice-status"
        accessibilityLiveRegion="polite"
        role="status"
        style={styles.visuallyHidden}
      >
        {message ? <Text style={statusTextStyle}>{message}</Text> : null}
      </View>
      {visible ? (
        <View
          style={{
            paddingTop: insets.top + spacing.sm,
            paddingLeft: insets.left + spacing.md,
            paddingRight: insets.right + spacing.md,
            paddingBottom: spacing.sm,
          }}
        >
          <GlassPanel>
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Text style={statusTextStyle}>{message}</Text>
            </View>
            <QuietButton
              label={t('offline.pending.open')}
              onPress={() => router.push('/pending')}
            />
          </GlassPanel>
        </View>
      ) : null}
      <SafeAreaInsetsContext.Provider value={visible ? { ...insets, top: 0 } : insets}>
        {children}
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

// Stryker disable next-line all: layout only
const styles = StyleSheet.create({
  root: { flex: 1 },
  visuallyHidden: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 1,
    height: 1,
    overflow: 'hidden',
  },
});
