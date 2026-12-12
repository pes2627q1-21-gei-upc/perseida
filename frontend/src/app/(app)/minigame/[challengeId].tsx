import { useEffect, useRef, useState } from 'react';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';

import { MinigameScreen } from '../../../features/minigame/components/MinigameScreen';

/** `/minigame/<id>?name=<other player>`: a challenge of the minigame (TG-97). */
export default function MinigameRoute() {
  const { challengeId, name } = useLocalSearchParams<{ challengeId: string; name?: string }>();
  const router = useRouter();
  const isFocused = useIsFocused();
  const hasBeenFocused = useRef(false);
  const wasFocused = useRef(false);
  const [visit, setVisit] = useState(0);

  // The route stays mounted in the tabs when it is left (review of PR #285): a new key for
  // each challenge and each visit starts the screen from scratch, as in events/[id].tsx.
  useEffect(() => {
    if (isFocused && hasBeenFocused.current && !wasFocused.current) {
      setVisit((currentVisit) => currentVisit + 1);
    }
    if (isFocused) hasBeenFocused.current = true;
    wasFocused.current = isFocused;
  }, [isFocused]);

  return (
    <MinigameScreen
      key={`${challengeId}:${visit}`}
      challengeId={challengeId}
      opponentName={name}
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/chat/direct');
      }}
    />
  );
}
