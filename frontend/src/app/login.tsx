import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { signInForE2E } from '../features/auth/api/e2eSignIn';
import { completeGoogleSignIn, homeRoute } from '../features/auth/completeGoogleSignIn';
import { GoogleLogo } from '../features/auth/components/GoogleLogo';
import { PerseidShower } from '../features/auth/components/PerseidShower';
import { useGoogleAuth } from '../features/auth/hooks/useGoogleAuth';
import { isAccountBlocked } from '../features/auth/accountBlocked';
import { LOGOUT_NOTICE } from '../features/auth/hooks/useLogout';
import { authErrorMessage, toAuthErrorMessage } from '../features/auth/strings';
import { getTokens } from '../features/auth/tokenStorage';
import { useTheme } from '../shared/theme';
import { GelButton, GlassPanel, QuietButton, SkyBackground } from '../shared/ui';

const ERROR_CODE = /^[A-Z][A-Z0-9_]*$/;

/** Sign-in screen. Its memorable element is the Perseid shower over the lake. */
export default function LoginScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { notice: noticeParam } = useLocalSearchParams<{ notice?: string }>();
  // A sign-out that the server could not confirm sends us here with a notice param.
  const [pressedNotice, setPressedNotice] = useState<string | null>(null);
  const [e2ePending, setE2ePending] = useState(false);
  let paramNotice: string | null = null;
  if (noticeParam === LOGOUT_NOTICE) paramNotice = t('auth.logoutNotConfirmed');
  else if (isAccountBlocked(noticeParam)) paramNotice = authErrorMessage(noticeParam, false);
  // An error code from the return of the web sign-in (/oauth/callback, TG-849).
  else if (noticeParam && ERROR_CODE.test(noticeParam)) paramNotice = authErrorMessage(noticeParam);
  const notice = pressedNotice ?? paramNotice;

  const { signIn, isAuthenticating } = useGoogleAuth({
    onSuccess: async (idToken) => {
      router.replace(await completeGoogleSignIn(idToken));
    },
    onError: (err) => setPressedNotice(toAuthErrorMessage(err)),
    onCancel: () => {
      // Cancellation dismisses browser tab and keeps UI interactive
    },
  });

  // Android announces the live region below; iOS needs an explicit announcement.
  useEffect(() => {
    if (notice && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(notice);
  }, [notice]);

  // Route guard: if the user already has a valid session, redirect to the app (TG-43 #233)
  useEffect(() => {
    let mounted = true;
    void getTokens()
      .then(async (tokens) => {
        if (!tokens) return;
        const route = await homeRoute();
        if (mounted) router.replace(route);
      })
      .catch((error: unknown) => {
        if (mounted) {
          setPressedNotice(toAuthErrorMessage(error));
        }
      });
    return () => {
      mounted = false;
    };
  }, [router]);

  // Launches Google OAuth2 + PKCE authorization flow
  const handleContinue = async () => {
    if (isAuthenticating) return;
    try {
      await signIn();
    } catch (error: unknown) {
      setPressedNotice(toAuthErrorMessage(error));
    }
  };

  const handleE2ELogin = async () => {
    setE2ePending(true);
    try {
      await signInForE2E();
      router.replace('/(app)');
    } catch (error: unknown) {
      setPressedNotice(toAuthErrorMessage(error));
    } finally {
      setE2ePending(false);
    }
  };

  return (
    <SkyBackground behind={<PerseidShower />}>
      <View
        testID="login-screen"
        className="flex-1 items-center justify-center"
        style={{
          gap: theme.spacing.lg,
          paddingTop: insets.top + theme.spacing.lg,
          paddingBottom: insets.bottom + theme.spacing.lg,
          paddingHorizontal: theme.spacing.md,
        }}
      >
        <Text
          accessibilityRole="header"
          style={[theme.typography.display, { color: theme.colors.text.primary }]}
        >
          {/* The name of the app is not translated (US #93). */}
          Perseida
        </Text>
        <View style={{ width: '100%', maxWidth: theme.breakpoints.phone }}>
          <GlassPanel>
            <View style={{ gap: theme.spacing.md }}>
              <Text
                style={[
                  theme.typography.body,
                  { color: theme.colors.text.secondary, textAlign: 'center' },
                ]}
              >
                {t('auth.tagline')}
              </Text>
              <GelButton
                label={t('auth.continueWithGoogle')}
                icon={<GoogleLogo />}
                onPress={handleContinue}
                busy={isAuthenticating}
                disabled={isAuthenticating}
              />
              {Platform.OS === 'android' && process.env.EXPO_PUBLIC_E2E_BUILD === 'true' ? (
                <QuietButton
                  testID="e2e-login"
                  label={t('auth.testLogin')}
                  busy={e2ePending}
                  onPress={() => void handleE2ELogin()}
                />
              ) : null}
              {notice && (
                <Text
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  style={[
                    theme.typography.caption,
                    { color: theme.colors.text.secondary, textAlign: 'center' },
                  ]}
                >
                  {notice}
                </Text>
              )}
            </View>
          </GlassPanel>
        </View>
      </View>
    </SkyBackground>
  );
}
