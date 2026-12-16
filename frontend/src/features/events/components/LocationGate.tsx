import { type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { readingMaxWidth, useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel } from '../../../shared/ui';
import { useTabBarInset } from '../../navigation/useTabBarInset';
import type { Position } from '../../../shared/location/position';
import { useDeviceLocation } from '../../../shared/location/useDeviceLocation';
import { LocationMessage } from './LocationMessage';

export interface LocationGateTexts {
  denied: string;
  unavailable: string;
  locating: string;
  retry: string;
  useLocation: string;
}

/**
 * Waits for the person to ask before requesting location (TG-937), then says what is missing
 * until it has the position (with the event title on top when there is one). With the position it
 * hands it to `children`, which own the whole screen under the bar.
 */
export function LocationGate({
  texts,
  eventTitle,
  barBottom,
  children,
}: {
  texts: LocationGateTexts;
  eventTitle?: string | null;
  barBottom: number;
  children: (position: Position) => ReactNode;
}) {
  const { colors, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarInset = useTabBarInset();
  const { status, position, request } = useDeviceLocation();

  // Visual only: the reading column under the bar, clear of the safe areas and the tab bar.
  // Not mutated.
  // Stryker disable all
  const look = {
    column: [
      styles.column,
      {
        maxWidth: readingMaxWidth,
        gap: spacing.md,
        paddingTop: barBottom + spacing.md,
        paddingBottom: tabBarInset + spacing.md,
        paddingLeft: insets.left + spacing.md,
        paddingRight: insets.right + spacing.md,
      },
    ],
    eventTitle: [typography.bodyStrong, styles.center, { color: colors.text.primary }],
  };
  // Stryker restore all

  return (
    <View style={StyleSheet.absoluteFill}>
      {status === 'granted' && position ? (
        children(position)
      ) : (
        <ScrollView contentContainerStyle={look.column}>
          {/* On glass, like the rest: straight on the sky it does not reach 4.5:1 at sunset. */}
          {eventTitle ? (
            <GlassPanel>
              <Text style={look.eventTitle}>{eventTitle}</Text>
            </GlassPanel>
          ) : null}
          {status === 'denied' && (
            <LocationMessage message={texts.denied} retryLabel={texts.retry} />
          )}
          {status === 'unavailable' && (
            <LocationMessage
              message={texts.unavailable}
              retryLabel={texts.retry}
              onRetry={() => void request()}
            />
          )}
          {status === 'idle' && (
            <GlassPanel>
              <GelButton label={texts.useLocation} onPress={() => void request()} />
            </GlassPanel>
          )}
          {status === 'locating' && (
            <GlassPanel>
              <ActivityIndicator
                size="large"
                color={colors.text.primary}
                accessibilityLabel={texts.locating}
              />
            </GlassPanel>
          )}
        </ScrollView>
      )}
    </View>
  );
}

// Visual styles, not mutated.
// Stryker disable all
const styles = StyleSheet.create({
  column: { width: '100%', alignSelf: 'center' },
  center: { textAlign: 'center' },
});
