import { useRouter } from 'expo-router';

/** Back to where the person came from; opened from a link there is nowhere to go back to: home. */
export function useGoBack(): () => void {
  const router = useRouter();
  return () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
}
