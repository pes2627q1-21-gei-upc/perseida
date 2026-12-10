import { useLocalSearchParams, useRouter } from 'expo-router';

import { FollowListScreen } from '../../../features/follows/components/FollowListScreen';

/** `/follows/<id>?tab=followers|following`: the followers or the followed of a user (TG-62). */
export default function FollowsRoute() {
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: string | string[] }>();
  const router = useRouter();
  return (
    <FollowListScreen
      userId={id}
      // Anything but «following» (missing, unknown or repeated) opens the followers.
      initialTab={tab === 'following' ? 'following' : 'followers'}
      // The address says which tab is on the screen: `setParams` updates this entry, it adds none.
      onTabChange={(chosen) => router.setParams({ tab: chosen })}
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/');
      }}
    />
  );
}
