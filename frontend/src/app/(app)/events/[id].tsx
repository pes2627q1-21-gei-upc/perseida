import { useEffect, useRef, useState } from 'react';
import { useIsFocused, useLocalSearchParams } from 'expo-router';

import { EventDetailsScreen } from '../../../features/events/components/details/EventDetailsScreen';

/** `/events/{id}`: the technical sheet of an event (TG-55). */
export default function EventDetailsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isFocused = useIsFocused();
  const hasBeenFocused = useRef(false);
  const wasFocused = useRef(false);
  const [visit, setVisit] = useState(0);

  // Expo Router keeps hidden routes mounted in its stack. Reset only after a real blur/refocus,
  // not on the first focus, so mounting the screen does not repeat local-data effects.
  useEffect(() => {
    if (isFocused && hasBeenFocused.current && !wasFocused.current) {
      setVisit((currentVisit) => currentVisit + 1);
    }
    if (isFocused) hasBeenFocused.current = true;
    wasFocused.current = isFocused;
  }, [isFocused]);

  return <EventDetailsScreen key={`${id ?? ''}:${visit}`} eventId={id ?? ''} />;
}
