import { useLocalSearchParams } from 'expo-router';

import { ChatRoomScreen } from '../../../features/chat/components/ChatRoomScreen';
import { useOwnStack } from '../../../features/chat/hooks/useOwnStack';
import { useVisit } from '../../../features/chat/hooks/useVisit';

/**
 * `/chat/<eventId>`: the chat room of an event, over the list of rooms (TG-469). With
 * `?from=summary` it was opened from the summary of the event and goes back to it (TG-964); any
 * other value is ignored.
 */
export default function ChatRoomRoute() {
  const { eventId, from } = useLocalSearchParams<{ eventId: string; from?: string }>();
  const visit = useVisit();
  useOwnStack(from === 'summary');
  return (
    <ChatRoomScreen
      key={`${eventId}:${visit}`}
      eventId={eventId}
      from={from === 'summary' ? 'summary' : undefined}
    />
  );
}
