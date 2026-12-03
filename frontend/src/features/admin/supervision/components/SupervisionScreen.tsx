import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { useTheme } from '../../../../shared/theme';
import { QuietButton } from '../../../../shared/ui';
import { EventsPanel } from './EventsPanel';
import { MetricsPanel } from './MetricsPanel';

/** Supervision section of the admin panel (TG-79): usage metrics and published events. */
export function SupervisionScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { spacing, colors, typography } = useTheme();

  return (
    <View style={{ gap: spacing.lg }}>
      <View
        style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md }}
      >
        <Text
          accessibilityRole="header"
          style={[typography.headline, { color: colors.text.primary, flex: 1 }]}
        >
          {t('admin.supervision.title')}
        </Text>
        <QuietButton
          label={t('admin.supervision.backHome')}
          onPress={() => router.push('/panel')}
        />
      </View>
      <MetricsPanel />
      <EventsPanel />
    </View>
  );
}
