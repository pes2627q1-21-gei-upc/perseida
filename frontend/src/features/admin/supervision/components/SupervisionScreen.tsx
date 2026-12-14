import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { useTheme } from '../../../../shared/theme';
import { EventsPanel } from './EventsPanel';
import { MetricsPanel } from './MetricsPanel';

/** Supervision section of the admin panel (TG-79): usage metrics and published events. */
export function SupervisionScreen() {
  const { t } = useTranslation();
  const { spacing, colors, typography } = useTheme();

  return (
    <View style={{ gap: spacing.lg }}>
      <Text
        accessibilityRole="header"
        style={[typography.headline, { color: colors.text.primary }]}
      >
        {t('admin.supervision.title')}
      </Text>
      <MetricsPanel />
      <EventsPanel />
    </View>
  );
}
