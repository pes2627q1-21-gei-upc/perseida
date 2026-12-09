import { WifiSlash } from 'phosphor-react-native';
import { type ReactNode, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../theme';
import { GlassPanel } from '../ui';
import { isOfflineStoragePersistent } from './db';
import { useConnectivity } from './useConnectivity';

interface Props {
  /**
   * The screens under the strip. While it is visible it takes the top safe area, so they
   * receive a zero top inset and do not leave the same gap a second time.
   */
  children?: ReactNode;
}

/**
 * Glass strip at the top of the app while it is offline (TG-66, criteri 1). Text first: the icon
 * is decoration. The region is polite and always mounted, so a screen reader says the message
 * when it appears without moving the focus (WCAG 2.2 AA, 4.1.3).
 */
export function OfflineBanner({ children }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const visible = useConnectivity() === 'offline';
  // Without persistent storage the outbox is lost on reload: the strip does not promise to keep it.
  const message = t(isOfflineStoragePersistent() ? 'offline.banner' : 'offline.bannerVolatile');

  // VoiceOver has no live regions: on iOS the message is announced explicitly.
  useEffect(() => {
    if (visible && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
  }, [visible, message]);

  const { spacing } = theme;

  return (
    <View style={styles.root}>
      <View accessibilityLiveRegion="polite" role="status">
        {visible && (
          <View
            style={{
              paddingTop: insets.top + spacing.sm,
              paddingLeft: insets.left + spacing.md,
              paddingRight: insets.right + spacing.md,
              paddingBottom: spacing.sm,
            }}
          >
            <GlassPanel>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
                <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <WifiSlash size={theme.iconSizes.md} color={theme.colors.text.primary} />
                </View>
                <Text
                  style={[theme.typography.body, { flex: 1, color: theme.colors.text.primary }]}
                >
                  {message}
                </Text>
              </View>
            </GlassPanel>
          </View>
        )}
      </View>
      <SafeAreaInsetsContext.Provider value={visible ? { ...insets, top: 0 } : insets}>
        {children}
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

// Stryker disable next-line all: layout only
const styles = StyleSheet.create({ root: { flex: 1 } });
