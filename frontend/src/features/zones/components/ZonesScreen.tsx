import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { readingMaxWidth, useTheme } from '../../../shared/theme';
import { GlassPanel, SkyBackground, TopBar } from '../../../shared/ui';
import { LocationGate } from '../../events/components/LocationGate';
import { useGoBack } from '../../navigation/useGoBack';
import { useEventTitle } from '../../outings/hooks/useEventTitle';

/**
 * The zones recommended to observe an event (TG-72): it asks for the location of the person
 * when it opens, and says what is missing until it has it.
 */
export function ZonesScreen({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const goBack = useGoBack();
  const [barBottom, setBarBottom] = useState(0);
  const eventTitle = useEventTitle(eventId);
  const { colors, spacing, typography } = useTheme();

  // Visual only: until the list comes (next PR) the title is all there is once located. Not mutated.
  // Stryker disable all
  const look = {
    placeholder: {
      padding: spacing.md,
      paddingTop: barBottom + spacing.md,
      maxWidth: readingMaxWidth,
    },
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
      <LocationGate
        texts={{
          denied: t('zones.location.denied'),
          unavailable: t('zones.location.unavailable'),
          locating: t('zones.location.locating'),
          retry: t('zones.location.retry'),
        }}
        eventTitle={eventTitle}
        barBottom={barBottom}
      >
        {/* The list comes with the recommendations (TG-72, next PR). */}
        {() =>
          eventTitle ? (
            <View style={look.placeholder}>
              <GlassPanel>
                <Text style={look.eventTitle}>{eventTitle}</Text>
              </GlassPanel>
            </View>
          ) : null
        }
      </LocationGate>
    </SkyBackground>
  );
}

// Visual styles, not mutated.
// Stryker disable all
const styles = StyleSheet.create({
  center: { textAlign: 'center' },
});
