import { useCallback, useState } from 'react';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';

import { EventDetailsScreen } from '../../../features/events/components/details/EventDetailsScreen';

/** `/events/{id}`: the technical sheet of an event (TG-55). */
export default function EventDetailsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [visit, setVisit] = useState(0);

  // Expo Router keeps hidden routes mounted in its stack. Give each visit a fresh screen so its
  // scroll position and per-event state (such as the location-permission prompt) start clean.
  useFocusEffect(
    useCallback(() => {
      setVisit((currentVisit) => currentVisit + 1);
    }, []),
  );

  return <EventDetailsScreen key={`${id ?? ''}:${visit}`} eventId={id ?? ''} />;
}
