import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { readingMaxWidth, useTheme } from '../../../shared/theme';
import { GlassPanel, SkyBackground, TopBar } from '../../../shared/ui';
import { LocationMessage } from '../../events/components/LocationMessage';
import { useDeviceLocation } from '../../events/hooks/useDeviceLocation';
import { useEventTitle } from '../../outings/hooks/useEventTitle';

/**
 * The zones recommended to observe an event (TG-72): it asks for the location of the person
 * when it opens, and says what is missing until it has it.
 */
export function ZonesScreen({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const [barBottom, setBarBottom] = useState(0);
  const eventTitle = useEventTitle(eventId);
  const { status, request } = useDeviceLocation();

  // On opening, and again when the permission was given in the settings (back to `idle`).
  useEffect(() => {
    if (status === 'idle') void request();
  }, [status, request]);

  function goBack() {
    // Opened from a link there is nowhere to go back to: go home instead.
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  // Visual only: the reading column under the bar, clear of the safe areas. Not mutated.
  // Stryker disable all
  const look = {
    column: [
      styles.column,
      {
        maxWidth: readingMaxWidth,
        gap: spacing.md,
        paddingTop: barBottom + spacing.md,
        paddingBottom: insets.bottom + spacing.md,
        paddingLeft: insets.left + spacing.md,
        paddingRight: insets.right + spacing.md,
      },
    ],
    eventTitle: [typography.bodyStrong, styles.center, { color: colors.text.primary }],
  };
  // Stryker restore all

  return (
    <SkyBackground>
      <TopBar
        title={t('zones.title')}
        testID="zones-top-bar"
        onBack={goBack}
        onLayout={setBarBottom}
      />
      <View style={StyleSheet.absoluteFill}>
        <ScrollView contentContainerStyle={look.column}>
          {/* On glass, like the rest: straight on the sky it does not reach 4.5:1 at sunset. */}
          {eventTitle ? (
            <GlassPanel>
              <Text style={look.eventTitle}>{eventTitle}</Text>
            </GlassPanel>
          ) : null}
          {status === 'denied' && (
            <LocationMessage
              message={t('zones.location.denied')}
              retryLabel={t('zones.location.retry')}
            />
          )}
          {status === 'unavailable' && (
            <LocationMessage
              message={t('zones.location.unavailable')}
              retryLabel={t('zones.location.retry')}
              onRetry={() => void request()}
            />
          )}
          {(status === 'idle' || status === 'locating') && (
            <GlassPanel>
              <ActivityIndicator
                size="large"
                color={colors.text.primary}
                accessibilityLabel={t('zones.location.locating')}
              />
            </GlassPanel>
          )}
          {/* The list comes with the recommendations (TG-72, next PR). */}
        </ScrollView>
      </View>
    </SkyBackground>
  );
}

// Visual styles, not mutated.
// Stryker disable all
const styles = StyleSheet.create({
  column: { width: '100%', alignSelf: 'center' },
  center: { textAlign: 'center' },
});
