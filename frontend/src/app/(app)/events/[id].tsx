import { useLocalSearchParams } from 'expo-router';

import { EventDetailsScreen } from '../../../../features/events/components/details/EventDetailsScreen';

/** `/events/{id}`: the technical sheet of an event (TG-55). */
export default function EventDetailsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EventDetailsScreen eventId={id ?? ''} />;
}
