import { useEffect } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel } from '../../../shared/ui';

/**
 * Without the position of the device (TG-352, TG-72): `denied` points to the settings (coming
 * back with the permission asks again by itself), `unavailable` offers to try again with
 * `onRetry`. Read out as it appears.
 */
export function LocationMessage({
  message,
  retryLabel,
  onRetry,
}: {
  message: string;
  retryLabel: string;
  onRetry?: () => void;
}) {
  const { colors, spacing, typography } = useTheme();
  // Visual only, not mutated.
  // Stryker disable all
  const look = {
    content: { gap: spacing.md },
    text: [typography.body, styles.center, { color: colors.text.primary }],
  };
  // Stryker restore all

  useEffect(() => {
    // Android reads the live region by itself; iOS needs an explicit announcement.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  return (
    <GlassPanel>
      <View style={look.content}>
        <Text accessibilityLiveRegion="polite" style={look.text}>
          {message}
        </Text>
        {onRetry ? <GelButton label={retryLabel} onPress={onRetry} /> : null}
      </View>
    </GlassPanel>
  );
}

// Visual styles, not mutated.
// Stryker disable all
const styles = StyleSheet.create({
  center: { textAlign: 'center' },
});
