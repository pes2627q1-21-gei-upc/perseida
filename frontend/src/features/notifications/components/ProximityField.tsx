import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { useDeviceLocation } from '../../../shared/location/useDeviceLocation';
import type { components } from '../../../shared/api/schema';
import { type Theme, useTheme } from '../../../shared/theme';
import { GelButton, GelSegmented, QuietButton } from '../../../shared/ui';

type NotificationLocation = components['schemas']['NotificationLocationBody'];

const RADII = [50, 100, 500] as const;
const DEFAULT_RADIUS_KM = 100;

interface Props {
  value: NotificationLocation | null;
  onChange: (value: NotificationLocation | null) => void;
}

/**
 * Proximity filter of the notification preferences (TG-74). The place is the one of the device,
 * asked on demand; its coordinates are never shown. Without permission the rest still works.
 */
export function ProximityField({ value, onChange }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);
  const location = useDeviceLocation();
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });

  // Each answer of the device gives a new `position` object, so this runs once per answer.
  useEffect(() => {
    if (location.status === 'granted' && location.position) {
      latest.current({ ...location.position, radius_km: DEFAULT_RADIUS_KM });
    }
  }, [location.status, location.position]);

  const hint =
    location.status === 'denied' || location.status === 'unavailable'
      ? t(`notifications.proximity.${location.status}`)
      : null;

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.title}>
        {t('notifications.proximity.title')}
      </Text>
      {value ? (
        <>
          <Text style={styles.text}>{t('notifications.proximity.saved')}</Text>
          <GelSegmented
            kind="choice"
            accessibilityLabel={t('notifications.proximity.radiusLabel')}
            options={RADII.map((km) => ({
              value: String(km),
              label: t(`notifications.proximity.radius.${km}`),
            }))}
            value={String(value.radius_km)}
            onChange={(km) => onChange({ ...value, radius_km: Number(km) })}
          />
          <QuietButton label={t('notifications.proximity.clear')} onPress={() => onChange(null)} />
        </>
      ) : (
        <>
          <GelButton
            label={t('notifications.proximity.useLocation')}
            disabled={location.status === 'locating'}
            onPress={() => void location.request()}
          />
          {hint && (
            <Text accessibilityLiveRegion="polite" style={styles.text}>
              {hint}
            </Text>
          )}
        </>
      )}
    </View>
  );
}

// Purely visual styles, all from theme tokens.
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    section: { gap: spacing.sm, paddingVertical: spacing.xs },
    title: { ...typography.bodyStrong, color: colors.text.primary },
    text: { ...typography.caption, color: colors.text.secondary },
  });
}
// Stryker restore all
