import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, View } from 'react-native';

import { completeGoogleSignIn } from '../../features/auth/completeGoogleSignIn';
import { completeGoogleWebRedirect } from '../../features/auth/googleAuth';
import { isAppError } from '../../shared/errors';
import { useTheme } from '../../shared/theme';
import { SkyBackground } from '../../shared/ui';

/**
 * Web: Google comes back here, in the same tab, with the answer in the fragment (TG-849). The
 * sign-in is a full-page redirect because the page keeps COOP same-origin for expo-sqlite, and a
 * popup would lose `window.opener`. Errors go back to the sign-in screen as a notice code.
 */
export default function OAuthCallbackScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();

  useEffect(() => {
    const hash = (globalThis as { location?: { hash?: string } }).location?.hash ?? '';
    const result = completeGoogleWebRedirect(hash);
    void (async () => {
      if (result.type === 'cancel') {
        router.replace('/login');
        return;
      }
      if (result.type !== 'success') {
        const code = result.type === 'error' ? result.error.code : 'INTERNAL_ERROR';
        router.replace({ pathname: '/login', params: { notice: code } });
        return;
      }
      try {
        router.replace(await completeGoogleSignIn(result.idToken));
      } catch (error: unknown) {
        const code = isAppError(error) ? error.code : 'INTERNAL_ERROR';
        router.replace({ pathname: '/login', params: { notice: code } });
      }
    })();
  }, [router]);

  return (
    <SkyBackground>
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator
          accessibilityLabel={t('auth.signingIn')}
          color={theme.colors.text.primary}
          size="large"
        />
      </View>
    </SkyBackground>
  );
}
