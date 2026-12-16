import { useRouter } from 'expo-router';

/**
 * Where the buttons of the summary of an event go (`EventSheet`): its chat, its outings, its
 * recommended zones (TG-72), its technical sheet (TG-55) and the page of
 * an outing (TG-646). Shared by the map and the Events tab (TG-671).
 */
export function useEventSheetActions() {
  const router = useRouter();
  return {
    // `from` lets the room come back here: the chat tab keeps its own history (TG-964).
    onShowChat: (eventId: string) => router.push(`/chat/${eventId}?from=summary`),
    onShowOutings: (eventId: string) => router.push({ pathname: '/outings', params: { eventId } }),
    onShowZones: (eventId: string) => router.push(`/zones/${eventId}`),
    onShowDetails: (eventId: string) => router.push(`/events/${eventId}`),
    onOpenOuting: (outingId: string) => router.push(`/outings/${outingId}`),
  };
}
