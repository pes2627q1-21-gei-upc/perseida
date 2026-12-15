import { useRouter } from 'expo-router';

/**
 * Where the buttons of the summary of an event go (`EventSheet`): its outings, its meeting
 * points (TG-352), its recommended zones (TG-72), its technical sheet (TG-55) and the page of
 * an outing (TG-646). Shared by the map and the Events tab (TG-671).
 */
export function useEventSheetActions() {
  const router = useRouter();
  return {
    onShowChat: (eventId: string) => router.push(`/chat/${eventId}`),
    onShowOutings: (eventId: string) => router.push({ pathname: '/outings', params: { eventId } }),
    onShowMeetingPoints: (eventId: string) => router.push(`/meeting-points/${eventId}`),
    onShowZones: (eventId: string) => router.push(`/zones/${eventId}`),
    onShowDetails: (eventId: string) => router.push(`/events/${eventId}`),
    onOpenOuting: (outingId: string) => router.push(`/outings/${outingId}`),
  };
}
