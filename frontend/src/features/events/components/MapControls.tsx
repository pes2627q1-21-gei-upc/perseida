import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { readingMaxWidth, useTheme } from '../../../shared/theme';
import { GelSegmented, GlassPanel, type SegmentOption } from '../../../shared/ui';

import type { EventFilter } from '../classifyEvents';

interface Props {
  filter: EventFilter;
  onFilterChange: (filter: EventFilter) => void;
  /** Already translated warning that the outings could not be loaded; the panel says it (TG-646). */
  outingsWarning?: string;
}

/**
 * Controls of the events map (TG-52): the Active | Upcoming | Outings | All filter (criterion 2),
 * in a glass panel at the bottom of the screen and in its flow: within reach of the thumb, and
 * never over the map. The list of the events is in the Agenda (TG-728). It keeps clear of the home
 * indicator and stays at a readable width on wide screens.
 */
export function MapControls({ filter, onFilterChange, outingsWarning }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  const filters: SegmentOption<EventFilter>[] = [
    { value: 'active', label: t('events.filter.active') },
    { value: 'upcoming', label: t('events.filter.upcoming') },
    { value: 'outings', label: t('events.filter.outings') },
    { value: 'all', label: t('events.filter.all') },
  ];
  return (
    <View
      testID="map-controls"
      style={[
        {
          paddingTop: theme.spacing.sm,
          paddingBottom: insets.bottom + theme.spacing.sm,
          paddingLeft: insets.left + theme.spacing.md,
          paddingRight: insets.right + theme.spacing.md,
        },
      ]}
    >
      <View testID="map-controls-panel" style={[styles.panel, { maxWidth: readingMaxWidth }]}>
        <GlassPanel>
          <View style={{ gap: theme.spacing.sm }}>
            {outingsWarning ? (
              <Text
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                style={[theme.typography.caption, { color: theme.colors.text.primary }]}
              >
                {outingsWarning}
              </Text>
            ) : null}
            <GelSegmented
              options={filters}
              value={filter}
              onChange={onFilterChange}
              accessibilityLabel={t('events.filter.label')}
              kind="choice"
            />
          </View>
        </GlassPanel>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { alignSelf: 'flex-start' },
});
