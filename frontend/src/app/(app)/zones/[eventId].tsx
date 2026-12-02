import { useLocalSearchParams } from 'expo-router';

import { ZonesScreen } from '../../../features/zones/components/ZonesScreen';

/** `/zones/{eventId}`: the zones recommended to observe an event (TG-72). */
export default function ZonesRoute() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  return <ZonesScreen eventId={eventId} />;
}
