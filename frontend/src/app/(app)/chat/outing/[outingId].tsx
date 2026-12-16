import { useLocalSearchParams } from 'expo-router';

import { ChatRoomScreen } from '../../../../features/chat/components/ChatRoomScreen';
import { useVisit } from '../../../../features/chat/hooks/useVisit';

/** `/chat/outing/<outingId>`: the chat room of an outing, over the list of rooms (TG-668). */
export default function OutingChatRoute() {
  const { outingId } = useLocalSearchParams<{ outingId: string }>();
  const visit = useVisit();
  return <ChatRoomScreen key={`${outingId}:${visit}`} outingId={outingId} />;
}
