import { useEffect, useRef, useState } from 'react';
import { useIsFocused, useLocalSearchParams } from 'expo-router';

import { EventSummaryScreen } from '../../../../features/events/components/EventSummaryScreen';

export default function EventSummaryRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isFocused = useIsFocused();
  const hasBeenFocused = useRef(false);
  const wasFocused = useRef(false);
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    if (isFocused && hasBeenFocused.current && !wasFocused.current) {
      setVisit((currentVisit) => currentVisit + 1);
    }
    if (isFocused) hasBeenFocused.current = true;
    wasFocused.current = isFocused;
  }, [isFocused]);
  return <EventSummaryScreen key={`${id ?? ''}:${visit}`} eventId={id ?? ''} />;
}
