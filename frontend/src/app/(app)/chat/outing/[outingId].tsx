import { useLocalSearchParams } from 'expo-router';

import { ChatRoomScreen } from '../../../../features/chat/components/ChatRoomScreen';

/** `/chat/outing/<outingId>`: the chat room of an outing, over the list of rooms (TG-668). */
export default function OutingChatRoute() {
  const { outingId } = useLocalSearchParams<{ outingId: string }>();
  return <ChatRoomScreen outingId={outingId} />;
}
