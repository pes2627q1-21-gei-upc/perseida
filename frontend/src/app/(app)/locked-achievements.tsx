import { useRouter } from 'expo-router';

import { LockedAchievementsScreen } from '../../features/achievements/components/LockedAchievementsScreen';

/** `/locked-achievements`: the badges still to unlock (TG-861). */
export default function LockedAchievementsRoute() {
  const router = useRouter();
  return (
    <LockedAchievementsScreen
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/gamification');
      }}
    />
  );
}
