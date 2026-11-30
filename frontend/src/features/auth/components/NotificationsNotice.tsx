import { BellSlash } from 'phosphor-react-native';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../../shared/theme';
import { GlassPanel, QuietButton } from '../../../shared/ui';
import type { DeviceRegistrationStatus } from '../hooks/useDeviceRegistration';
import { isNoticeDismissed, saveNoticeDismissed } from '../noticeDismissal';

// How far the strip slides while it fades in and out, in dp.
const SLIDE = 8;

interface Props {
  status: DeviceRegistrationStatus;
  /**
   * The screens under the strip. While it is visible it takes the top safe area, so they
   * receive a zero top inset and do not leave the same gap a second time.
   */
  children?: ReactNode;
}

/**
 * Dismissible strip at the top of the app that explains, kindly, why there are no push
 * notifications (permission denied or FCM unavailable). Text first: the icon is decoration and
 * nothing depends on colour alone.
 */
export function NotificationsNotice({ status, children }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  // null while the stored choice is being read: the strip does not flash before it is known.
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    isNoticeDismissed()
      .then((value) => !cancelled && setDismissed(value))
      .catch(() => !cancelled && setDismissed(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const [leaving, setLeaving] = useState(false);
  const visible = (status === 'denied' || status === 'unavailable') && dismissed === false;

  // 0 = hidden, 1 = shown. Short and quiet (so-i-moviment.md): a fade with a few dp of slide,
  // and nothing at all with «reduce motion».
  const shown = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    const target = visible && !leaving ? 1 : 0;
    if (reduceMotion) {
      shown.value = target;
      return;
    }
    shown.value = withTiming(target, {
      duration: target === 1 ? theme.duration.base : theme.duration.fast,
      easing: Easing.out(Easing.cubic),
    });
  }, [visible, leaving, reduceMotion, shown, theme.duration.base, theme.duration.fast]);
  const motion = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateY: (shown.value - 1) * SLIDE }],
  }));

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setDismissed(true), theme.duration.fast);
    return () => clearTimeout(timer);
  }, [leaving, theme.duration.fast]);

  const dismiss = () => {
    saveNoticeDismissed().catch(() => undefined);
    if (reduceMotion) setDismissed(true);
    else setLeaving(true);
  };

  const { spacing } = theme;

  return (
    <>
      {/* Mounted before there is anything to say: a live region that appears together with its
          text is not announced by TalkBack or VoiceOver. */}
      <View testID="notifications-live-region" accessibilityLiveRegion="polite">
        {visible && (
          <Animated.View
            testID="notifications-notice"
            style={[
              motion,
              {
                paddingTop: insets.top + spacing.sm,
                paddingLeft: insets.left + spacing.md,
                paddingRight: insets.right + spacing.md,
                paddingBottom: spacing.sm,
              },
            ]}
          >
            <GlassPanel>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
                <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <BellSlash size={theme.iconSizes.md} color={theme.colors.text.primary} />
                </View>
                <Text
                  style={[theme.typography.body, { flex: 1, color: theme.colors.text.primary }]}
                >
                  {t(status === 'denied' ? 'notifications.denied' : 'notifications.unavailable')}
                </Text>
              </View>
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  justifyContent: 'flex-end',
                  gap: spacing.sm,
                  marginTop: spacing.sm,
                }}
              >
                {status === 'denied' && (
                  <QuietButton
                    label={t('notifications.openSettings')}
                    onPress={() => void Linking.openSettings()}
                  />
                )}
                <QuietButton label={t('notifications.dismiss')} onPress={dismiss} />
              </View>
            </GlassPanel>
          </Animated.View>
        )}
      </View>
      <SafeAreaInsetsContext.Provider value={visible ? { ...insets, top: 0 } : insets}>
        {children}
      </SafeAreaInsetsContext.Provider>
    </>
  );
}
