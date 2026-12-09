import { useLocalSearchParams, useRouter } from 'expo-router';

import { MinigameScreen } from '../../../features/minigame/components/MinigameScreen';

/** `/minigame/<id>?name=<other player>`: a challenge of the minigame (TG-97). */
export default function MinigameRoute() {
  const { challengeId, name } = useLocalSearchParams<{ challengeId: string; name?: string }>();
  const router = useRouter();
  return (
    <MinigameScreen
      challengeId={challengeId}
      opponentName={name}
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/chat/direct');
      }}
    />
  );
}
