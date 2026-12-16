import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { useTheme } from '../../../shared/theme';
import { GlassPanel, SkyBackground, TopBar } from '../../../shared/ui';
import type { Position } from '../../../shared/location/position';
import { LocationGate } from '../../events/components/LocationGate';
import { useEventSummary } from '../../events/hooks/useEventSummary';
import { useGoBack } from '../../navigation/useGoBack';
import { useObservationTime } from '../hooks/useObservationTime';
import { useRecommendedZones } from '../hooks/useRecommendedZones';
import { isEventOutOfSight } from '../eventInSight';
import { ZoneList } from './ZoneList';

/** The zones around the position, with the title of the event on top (TG-72). */
function RecommendedZones({
  position,
  eventId,
  eventTitle,
  barBottom,
}: {
  position: Position;
  eventId: string;
  eventTitle: string | undefined;
  barBottom: number;
}) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const { ready, at } = useObservationTime(eventId);
  // TG-969: the score weighs the sky of each zone, not whether the event can be seen from it.
  // From the summary, the event is in its cache even beyond the 30 days of the map.
  const summary = useEventSummary(eventId);
  const eventPlace = summary.status === 'ready' ? summary.event.location : undefined;
  const outOfSight = isEventOutOfSight(eventPlace, position);
  // Here and not in the header: the header mounts again when the list loads.
  useAnnounceOnIos(outOfSight ? t('zones.outOfSight') : undefined);
  // Nothing is asked until we know if the forecast is for a time: meanwhile, the list loads.
  const zones = useRecommendedZones(ready ? position : null, at);
  const status = ready && zones.status !== 'pending' ? zones.status : 'loading';

  // On glass, like the rest: straight on the sky it does not reach 4.5:1 at sunset.
  // Visual only, not mutated.
  // Stryker disable all
  const titleStyle = [typography.bodyStrong, styles.center, { color: colors.text.primary }];
  const warningStyle = [typography.body, styles.center, { color: colors.text.primary }];
  const headerStyle = { gap: spacing.md };
  // Stryker restore all
  const header =
    eventTitle || outOfSight ? (
      <View style={headerStyle}>
        {eventTitle && (
          <GlassPanel>
            <Text style={titleStyle}>{eventTitle}</Text>
          </GlassPanel>
        )}
        {outOfSight && (
          <GlassPanel>
            <Text style={warningStyle} accessibilityLiveRegion="polite">
              {t('zones.outOfSight')}
            </Text>
          </GlassPanel>
        )}
      </View>
    ) : undefined;

  return (
    <ZoneList
      status={status}
      zones={zones.data ?? []}
      error={zones.error}
      onRetry={() => void zones.refetch()}
      topInset={barBottom}
      header={header}
      showScores={!outOfSight}
    />
  );
}

/**
 * The zones recommended to observe an event (TG-72): it asks for the location of the person
 * when it opens, says what is missing until it has it, and then lists the zones around it.
 */
export function ZonesScreen({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const goBack = useGoBack();
  const [barBottom, setBarBottom] = useState(0);
  // The summary cache first: the event may be beyond the 30 days of the map.
  const summary = useEventSummary(eventId);
  const eventTitle = summary.status === 'ready' ? summary.event.title : undefined;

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
          useLocation: t('zones.location.useLocation'),
        }}
        eventTitle={eventTitle}
        barBottom={barBottom}
      >
        {(position) => (
          <RecommendedZones
            position={position}
            eventId={eventId}
            eventTitle={eventTitle}
            barBottom={barBottom}
          />
        )}
      </LocationGate>
    </SkyBackground>
  );
}

// Visual styles, not mutated.
// Stryker disable all
const styles = StyleSheet.create({
  center: { textAlign: 'center' },
});
