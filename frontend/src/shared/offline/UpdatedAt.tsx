import { useTranslation } from 'react-i18next';
import { StyleSheet, Text } from 'react-native';

import { useTheme } from '../theme';
import { useConnectivity } from './useConnectivity';

/**
 * «Updated on…», only while offline (TG-66): how old what is on screen is. `at` is the
 * `dataUpdatedAt` of the query; 0 means there is no data. On solid glass, to stay legible over
 * any sky.
 */
export function UpdatedAt({ at }: { at: number }) {
  const { t, i18n } = useTranslation();
  const { colors, radii, spacing, typography } = useTheme();
  const offline = useConnectivity() === 'offline';

  if (!offline || !at) return null;

  const date = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(at);

  return (
    <Text
      style={[
        typography.caption,
        styles.pill,
        {
          color: colors.text.primary,
          backgroundColor: colors.surface.glassSolid,
          borderRadius: radii.pill,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.xs,
        },
      ]}
    >
      {t('offline.updatedAt', { date })}
    </Text>
  );
}

// Stryker disable next-line all: layout only
const styles = StyleSheet.create({ pill: { alignSelf: 'center', overflow: 'hidden' } });
