import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../../shared/theme';
import { GlassPanel, QuietButton } from '../../../shared/ui';
import type { DeviceRegistrationStatus } from '../hooks/useDeviceRegistration';

// The person closed the notice: it does not come back on the next launch (TG-73 criterion 14).
const DISMISSED_KEY = 'perseida.notificationsNoticeDismissed';

interface Props {
  status: DeviceRegistrationStatus;
}

/**
 * Dismissible strip at the top of the app that explains, kindly, why there are no push
 * notifications (permission denied or FCM unavailable). Text only: no colour-only meaning.
 */
export function NotificationsNotice({ status }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  // null while the stored choice is being read: the strip does not flash before it is known.
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    SecureStore.getItemAsync(DISMISSED_KEY)
      .then((value) => !cancelled && setDismissed(value === '1'))
      .catch(() => !cancelled && setDismissed(false));
    return () => {
      cancelled = true;
    };
  }, []);

  if ((status !== 'denied' && status !== 'unavailable') || dismissed !== false) return null;

  const dismiss = () => {
    setDismissed(true);
    SecureStore.setItemAsync(DISMISSED_KEY, '1').catch(() => undefined);
  };

  return (
    <View
      style={{
        paddingTop: insets.top + theme.spacing.sm,
        paddingHorizontal: theme.spacing.md,
        paddingBottom: theme.spacing.sm,
      }}
    >
      <GlassPanel>
        <View accessibilityLiveRegion="polite" style={{ gap: theme.spacing.sm }}>
          <Text style={[theme.typography.body, { color: theme.colors.text.primary }]}>
            {t(status === 'denied' ? 'notifications.denied' : 'notifications.unavailable')}
          </Text>
        </View>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: theme.spacing.sm,
            marginTop: theme.spacing.sm,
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
    </View>
  );
}
