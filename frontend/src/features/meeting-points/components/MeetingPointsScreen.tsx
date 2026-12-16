import { type ReactElement, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import type { Position } from '../../../shared/location/position';
import { useTheme } from '../../../shared/theme';
import { GlassPanel, SkyBackground, TopBar } from '../../../shared/ui';
import { LocationGate } from '../../events/components/LocationGate';
import { useGoBack } from '../../navigation/useGoBack';
import { useEventTitle } from '../../outings/hooks/useEventTitle';
import type { MeetingPointProfile } from '../api/meetingPoints';
import { useMeetingPoints } from '../hooks/useMeetingPoints';
import { MeetingPointList } from './MeetingPointList';
import { ProfileSwitch } from './ProfileSwitch';

/**
 * The places recommended to meet for an event (TG-352): it asks for the location of the person
 * when it opens, and shows the places of the chosen profile (watch party by default) around it.
 * The page only orchestrates: the list, its states and the profile are their own components.
 */
export function MeetingPointsScreen({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const goBack = useGoBack();
  const { colors, spacing, typography } = useTheme();
  const [barBottom, setBarBottom] = useState(0);
  const [profile, setProfile] = useState<MeetingPointProfile>('watch_party');
  const eventTitle = useEventTitle(eventId);

  // Visual only. Not mutated.
  // Stryker disable all
  const look = {
    eventTitle: [typography.bodyStrong, styles.center, { color: colors.text.primary }],
    header: { gap: spacing.md },
  };
  // Stryker restore all

  // On glass, like the rest: straight on the sky it does not reach 4.5:1 at sunset.
  const title = eventTitle ? <Text style={look.eventTitle}>{eventTitle}</Text> : null;

  // The list is only drawn with the position, so nothing is asked of the API until it is there.
  const list = (position: Position) => (
    <MeetingPointsGranted
      profile={profile}
      position={position}
      barBottom={barBottom}
      header={
        <GlassPanel>
          <View style={look.header}>
            {title}
            <ProfileSwitch value={profile} onChange={setProfile} />
          </View>
        </GlassPanel>
      }
    />
  );

  return (
    <SkyBackground>
      <TopBar
        title={t('meetingPoints.title')}
        testID="meeting-points-top-bar"
        onBack={goBack}
        onLayout={setBarBottom}
      />
      <LocationGate
        texts={{
          denied: t('meetingPoints.location.denied'),
          unavailable: t('meetingPoints.location.unavailable'),
          locating: t('meetingPoints.location.locating'),
          retry: t('meetingPoints.location.retry'),
          useLocation: t('meetingPoints.location.useLocation'),
        }}
        eventTitle={eventTitle}
        barBottom={barBottom}
      >
        {list}
      </LocationGate>
    </SkyBackground>
  );
}

function MeetingPointsGranted({
  profile,
  position,
  barBottom,
  header,
}: {
  profile: MeetingPointProfile;
  position: Position;
  barBottom: number;
  header: ReactElement;
}) {
  const points = useMeetingPoints(profile, position);

  let listStatus: 'loading' | 'error' | 'success' = 'loading';
  if (points.isError) listStatus = 'error';
  else if (points.isSuccess) listStatus = 'success';

  return (
    <MeetingPointList
      status={listStatus}
      points={points.data ?? []}
      error={points.error}
      onRetry={() => void points.refetch()}
      topInset={barBottom}
      header={header}
    />
  );
}

// Visual styles, not mutated.
// Stryker disable all
const styles = StyleSheet.create({
  center: { textAlign: 'center' },
});
