import { CaretDown, CaretUp } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage, type AppError } from '../../../shared/errors';
import { focusRingShadow, useTheme } from '../../../shared/theme';
import {
  GelChip,
  GelSegmented,
  GlassPanel,
  QuietButton,
  type SegmentOption,
} from '../../../shared/ui';

import type { EventFilter } from '../classifyEvents';
import type { EventCategory, SearchRange } from '../api/getEvents';

export const MAP_EVENT_CATEGORIES: readonly EventCategory[] = [
  'lunar',
  'solar',
  'meteor_shower',
  'launch',
];

interface Props {
  filter: EventFilter;
  onFilterChange: (filter: EventFilter) => void;
  categories: readonly EventCategory[];
  onCategoryToggle: (category: EventCategory) => void;
  range: SearchRange;
  onRangeChange: (range: SearchRange) => void;
  nearOn: boolean;
  onNearChange: (enabled: boolean) => void;
  nearDisabled: boolean;
  locationMessage?: string;
  favoritesOnly: boolean;
  onFavoritesChange: (enabled: boolean) => void;
  favoritesDisabled: boolean;
  subscriptionsError?: AppError;
  onRetrySubscriptions?: () => void;
  /** Already translated warning that the outings could not be loaded; the panel says it (TG-646). */
  outingsWarning?: string;
}

/**
 * Controls of the events map (TG-52, TG-867): the primary event filter stays visible; the
 * additional agenda filters open in the panel's flow, never over the map.
 */
export function MapControls({
  filter,
  onFilterChange,
  categories,
  onCategoryToggle,
  range,
  onRangeChange,
  nearOn,
  onNearChange,
  nearDisabled,
  locationMessage,
  favoritesOnly,
  onFavoritesChange,
  favoritesDisabled,
  subscriptionsError,
  onRetrySubscriptions,
  outingsWarning,
}: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [expanded, setExpanded] = useState(false);
  const [disclosureFocused, setDisclosureFocused] = useState(false);

  const filters: SegmentOption<EventFilter>[] = [
    { value: 'active', label: t('events.filter.active') },
    { value: 'upcoming', label: t('events.filter.upcoming') },
    { value: 'outings', label: t('events.filter.outings') },
    { value: 'all', label: t('events.filter.all') },
  ];
  const ranges: SegmentOption<string>[] = [
    { value: '7', label: t('events.search.range.days7') },
    { value: '30', label: t('events.search.range.days30') },
    { value: '90', label: t('events.search.range.days90') },
  ];
  const subscriptionMessage = subscriptionsError
    ? errorMessage(t, subscriptionsError.code, subscriptionsError.retryable)
    : undefined;
  const statusTexts = {
    retry: t('events.retry'),
    retryHint: t('events.retryHint'),
  };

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
      <View testID="map-controls-panel" style={styles.panel}>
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
              wrap
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('events.search.mapFilters')}
              accessibilityState={{ expanded }}
              aria-expanded={expanded}
              onPress={() => setExpanded((current) => !current)}
              onFocus={() => setDisclosureFocused(true)}
              onBlur={() => setDisclosureFocused(false)}
              style={({ pressed }) => [
                styles.disclosure,
                {
                  minHeight: theme.touch.min,
                  paddingHorizontal: theme.spacing.md,
                  borderRadius: theme.radii.pill,
                  borderColor: theme.colors.surface.glassBorder,
                  backgroundColor: pressed ? theme.colors.surface.onGlass : 'transparent',
                  boxShadow: disclosureFocused
                    ? focusRingShadow(theme.colors.focusRing)
                    : undefined,
                },
              ]}
            >
              <View
                pointerEvents="none"
                style={[styles.disclosureContent, { gap: theme.spacing.sm }]}
              >
                <Text style={[theme.typography.bodyStrong, { color: theme.colors.text.primary }]}>
                  {t('events.search.mapFilters')}
                </Text>
                {expanded ? (
                  <CaretUp size={theme.iconSizes.sm} color={theme.colors.text.primary} />
                ) : (
                  <CaretDown size={theme.iconSizes.sm} color={theme.colors.text.primary} />
                )}
              </View>
            </Pressable>
            {expanded ? (
              <View style={{ gap: theme.spacing.md }}>
                {subscriptionsError ? (
                  <View style={{ gap: theme.spacing.sm }}>
                    <Text
                      style={[theme.typography.caption, { color: theme.colors.text.secondary }]}
                    >
                      {t('events.subscription.unavailable')}
                    </Text>
                    <Text
                      accessibilityRole="alert"
                      accessibilityLiveRegion="polite"
                      style={[theme.typography.body, { color: theme.colors.text.primary }]}
                    >
                      {subscriptionMessage}
                    </Text>
                    {onRetrySubscriptions ? (
                      <QuietButton
                        label={statusTexts.retry}
                        accessibilityHint={statusTexts.retryHint}
                        onPress={onRetrySubscriptions}
                      />
                    ) : null}
                  </View>
                ) : null}
                <View style={{ gap: theme.spacing.sm }}>
                  <Text style={[theme.typography.bodyStrong, { color: theme.colors.text.primary }]}>
                    {t('events.search.categories')}
                  </Text>
                  <View
                    accessibilityRole="group"
                    accessibilityLabel={t('events.search.categories')}
                    style={{ gap: theme.spacing.sm }}
                  >
                    {[MAP_EVENT_CATEGORIES.slice(0, 2), MAP_EVENT_CATEGORIES.slice(2)].map(
                      (row) => (
                        <View key={row[0]} style={[styles.categoryRow, { gap: theme.spacing.sm }]}>
                          {row.map((category) => (
                            <View key={category} style={styles.categoryChip}>
                              <GelChip
                                label={t(`events.category.${category}`)}
                                selected={categories.includes(category)}
                                onPress={() => onCategoryToggle(category)}
                              />
                            </View>
                          ))}
                        </View>
                      ),
                    )}
                  </View>
                </View>
                <View style={{ gap: theme.spacing.sm }}>
                  <Text style={[theme.typography.bodyStrong, { color: theme.colors.text.primary }]}>
                    {t('events.search.range.label')}
                  </Text>
                  <GelSegmented
                    kind="choice"
                    accessibilityLabel={t('events.search.range.label')}
                    value={String(range)}
                    onChange={(value) =>
                      onRangeChange(value === '7' ? 7 : value === '30' ? 30 : 90)
                    }
                    options={ranges}
                  />
                </View>
                <View style={{ gap: theme.spacing.xs }}>
                  <View
                    style={[
                      styles.switchRow,
                      { gap: theme.spacing.md, minHeight: theme.touch.min },
                    ]}
                  >
                    <Text
                      style={[
                        theme.typography.bodyStrong,
                        styles.switchLabel,
                        { color: theme.colors.text.primary },
                      ]}
                    >
                      {t('events.search.near.label')}
                    </Text>
                    <Switch
                      accessibilityLabel={t('events.search.near.label')}
                      accessibilityState={{ disabled: nearDisabled }}
                      value={nearOn}
                      disabled={nearDisabled}
                      onValueChange={onNearChange}
                      hitSlop={{
                        top: Math.ceil((theme.touch.min - SWITCH_HEIGHT) / 2),
                        bottom: Math.ceil((theme.touch.min - SWITCH_HEIGHT) / 2),
                      }}
                      trackColor={{
                        false: theme.colors.text.secondary,
                        true: theme.colors.gel.body[0],
                      }}
                      thumbColor={nearOn ? theme.colors.gel.text : theme.colors.surface.glassSolid}
                    />
                  </View>
                  {locationMessage ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      aria-live="polite"
                      style={[theme.typography.caption, { color: theme.colors.text.secondary }]}
                    >
                      {locationMessage}
                    </Text>
                  ) : null}
                </View>
                <View
                  style={[styles.switchRow, { gap: theme.spacing.md, minHeight: theme.touch.min }]}
                >
                  <Text
                    style={[
                      theme.typography.bodyStrong,
                      styles.switchLabel,
                      { color: theme.colors.text.primary },
                    ]}
                  >
                    {t('events.search.favorites')}
                  </Text>
                  <Switch
                    accessibilityLabel={t('events.search.favorites')}
                    accessibilityState={{ disabled: favoritesDisabled }}
                    value={favoritesOnly}
                    disabled={favoritesDisabled}
                    onValueChange={onFavoritesChange}
                    hitSlop={{
                      top: Math.ceil((theme.touch.min - SWITCH_HEIGHT) / 2),
                      bottom: Math.ceil((theme.touch.min - SWITCH_HEIGHT) / 2),
                    }}
                    trackColor={{
                      false: theme.colors.text.secondary,
                      true: theme.colors.gel.body[0],
                    }}
                    thumbColor={
                      favoritesOnly ? theme.colors.gel.text : theme.colors.surface.glassSolid
                    }
                  />
                </View>
              </View>
            ) : null}
          </View>
        </GlassPanel>
      </View>
    </View>
  );
}

const SWITCH_HEIGHT = 31;

const styles = StyleSheet.create({
  categoryRow: { flexDirection: 'row' },
  categoryChip: { flex: 1 },
  disclosure: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
  disclosureContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  panel: { width: '100%' },
  switchRow: { flexDirection: 'row', alignItems: 'center' },
  switchLabel: { flex: 1 },
});
