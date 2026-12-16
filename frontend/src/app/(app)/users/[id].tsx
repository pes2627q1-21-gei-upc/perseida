import { useLocalSearchParams, useRouter } from 'expo-router';

import { PublicProfileScreen } from '../../../features/profile';

/** `/users/<id>`: the public profile of a user, where a direct message can be started (TG-669). */
export default function PublicProfileRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  return (
    <PublicProfileScreen
      userId={id}
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/');
      }}
      onOpenConversation={(conversationId) =>
        router.push({ pathname: '/chat/direct/[conversationId]', params: { conversationId } })
      }
    />
  );
}
