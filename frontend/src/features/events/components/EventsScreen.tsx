import { useIsFocused, useRouter } from 'expo-router';
import { MapTrifold } from 'phosphor-react-native';
import { type ReactElement, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AccessibilityInfo,
  FlatList,
  Platform,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppError, errorMessage } from '../../../shared/errors';
import { readingMaxWidth, useTheme } from '../../../shared/theme';
import {
  GelChip,
  GelSegmented,
  GlassPanel,
  QuietButton,
  SkyBackground,
  StatusPanel,
  useReduceTransparency,
} from '../../../shared/ui';
import { useTabBarInset } from '../../navigation/useTabBarInset';
import type { EventCategory, EventSearchFilters, SearchRange } from '../api/getEvents';
import { type ClassifiedEvent, statusOn } from '../classifyEvents';
import { distanceKm } from '../distance';
import { useDeviceLocation } from '../../../shared/location/useDeviceLocation';
import { useEventSearch } from '../hooks/useEventSearch';
import { useEventSheetActions } from '../hooks/useEventSheetActions';
import { useMySubscriptions, useToggleSubscription } from '../hooks/useSubscriptions';
import { useIsWide } from '../useIsWide';
import { EventRow } from './EventRow';
import { EventSheet } from './EventSheet';
import { useMyEvents } from './MyEvents';

/** Order of the category chips; the chosen ones are sent in this order. */
const CATEGORIES: readonly EventCategory[] = ['lunar', 'solar', 'meteor_shower', 'launch'];
const RANGES: readonly SearchRange[] = [7, 30, 90];
const DEFAULT_RANGE: SearchRange = 30;
/** Height of the native iOS switch (51×31 pt); its hitSlop makes up the rest up to touch.min. */
const SWITCH_HEIGHT = 31;

/**
 * Events tab (TG-51): the events of the chosen categories and date range, and near the device
 * when «Near me» is on, with the distance to the ones that have a place. A row opens the summary
 * of its event (TG-671): a modal sheet on phones, a panel beside the list on wide screens, as
 * on the map; the list stays mounted under it, so closing it keeps the filters and the scroll.
 * The star of each row follows the event, and «Mine» lists the ones followed (TG-53).
 */
export function EventsScreen() {
  const { t } = useTranslation();
  const { colors, iconSizes, radii, spacing, touch, typography } = useTheme();
  const reduceTransparency = useReduceTransparency();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tabBarInset = useTabBarInset();
  const location = useDeviceLocation();
  const focused = useIsFocused();
  const wide = useIsWide();
  const sheetActions = useEventSheetActions();
  const [selected, setSelected] = useState<ClassifiedEvent | null>(null);
  const closeSheet = useCallback(() => setSelected(null), []);

  const [categories, setCategories] = useState<EventCategory[]>([]);
  const [range, setRange] = useState<SearchRange>(DEFAULT_RANGE);
  const [nearOn, setNearOn] = useState(false);
  const [tab, setTab] = useState<'all' | 'mine'>('all');
  // Message of the last failed subscription of each event, by its id.
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const subscriptions = useMySubscriptions();
  const toggleSubscription = useToggleSubscription();
  const mine = useMyEvents(tab === 'mine');
  const followed = new Set(subscriptions.data?.map((event) => event.id));

  const denied = location.status === 'denied';
  // Off again when the location fails, but it can be turned on to try again unless denied.
  const nearShown = nearOn && (location.status === 'locating' || location.status === 'granted');
  const near = nearShown ? location.position : null;
  const locationMessage = {
    idle: undefined,
    granted: undefined,
    locating: nearOn ? t('events.search.near.locating') : undefined,
    denied: t('events.search.near.denied'),
    unavailable: t('events.search.near.unavailable'),
  }[location.status];
  const filters: EventSearchFilters = { categories, range, near };
  const { data, isLoading, isError, error, refetch, isPlaceholderData } = useEventSearch(filters);

  // What the live regions say; only once the results of the current filters are here.
  let resultsMessage: string | undefined;
  if (data && !isError && !isPlaceholderData) {
    resultsMessage =
      data.length > 0
        ? t('events.search.results', { count: data.length })
        : t('events.search.empty');
  }

  // Android and the web read the polite live regions by themselves; iOS needs an announcement.
  useEffect(() => {
    if (resultsMessage && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(resultsMessage);
    }
  }, [resultsMessage]);
  useEffect(() => {
    if (locationMessage && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(locationMessage);
    }
  }, [locationMessage]);

  const now = new Date();
  const events = isError
    ? []
    : (data ?? []).map((event) => ({ ...event, status: statusOn(event, now) }));

  function toggleCategory(category: EventCategory) {
    setCategories((chosen) =>
      CATEGORIES.filter((item) =>
        item === category ? !chosen.includes(item) : chosen.includes(item),
      ),
    );
  }

  function toggleFollow(event: ClassifiedEvent) {
    // A new try clears the error of the last one.
    setRowErrors((errors) => {
      const others = { ...errors };
      delete others[event.id];
      return others;
    });
    toggleSubscription
      .mutateAsync({ event, subscribed: !followed.has(event.id) })
      .catch((failure: unknown) => {
        const message =
          failure instanceof AppError
            ? errorMessage(t, failure.code, failure.retryable)
            : t('errors.INTERNAL_ERROR');
        setRowErrors((others) => ({ ...others, [event.id]: message }));
      });
  }

  function toggleNear(on: boolean) {
    setNearOn(on);
    if (on) void location.request();
  }

  const secondary = [typography.caption, { color: colors.text.secondary }];
  const statusTexts = {
    loadingLabel: t('events.loading'),
    retry: t('events.retry'),
    retryHint: t('events.retryHint'),
  };

  const top = (
    <View style={{ gap: spacing.md }}>
      <View style={[styles.titleRow, { gap: spacing.sm }]}>
        <Text
          accessibilityRole="header"
          style={[typography.headline, styles.title, { color: colors.text.primary }]}
        >
          {t('nav.events')}
        </Text>
        <QuietButton
          label={t('events.search.openMap')}
          icon={<MapTrifold size={iconSizes.md} color={colors.text.primary} />}
          onPress={() => router.push('/map')}
        />
      </View>
      <GelSegmented
        kind="tabs"
        accessibilityLabel={t('events.tabs.label')}
        value={tab}
        onChange={setTab}
        options={[
          { value: 'all', label: t('events.tabs.all') },
          { value: 'mine', label: t('events.tabs.mine') },
        ]}
      />
    </View>
  );

  // On «All», why the stars are disabled when the subscriptions fail, with a retry (review of
  // the PR #138); «Mine» shows the same error as its own state.
  const subscriptionsNotice = subscriptions.isError ? (
    <View style={{ gap: spacing.sm }}>
      <Text style={secondary}>{t('events.subscription.unavailable')}</Text>
      <StatusPanel
        state="error"
        texts={statusTexts}
        code={subscriptions.error.code}
        onRetry={subscriptions.error.retryable ? () => void subscriptions.refetch() : undefined}
      />
    </View>
  ) : null;

  const searchControls = (
    <>
      {subscriptionsNotice}
      <GlassPanel>
        <View style={{ gap: spacing.md }}>
          <View style={{ gap: spacing.sm }}>
            <Text style={[typography.bodyStrong, { color: colors.text.primary }]}>
              {t('events.search.categories')}
            </Text>
            <View
              role="group"
              accessibilityLabel={t('events.search.categories')}
              style={[styles.chips, { gap: spacing.sm }]}
            >
              {CATEGORIES.map((category) => (
                <GelChip
                  key={category}
                  label={t(`events.category.${category}`)}
                  selected={categories.includes(category)}
                  onPress={() => toggleCategory(category)}
                />
              ))}
            </View>
          </View>

          <View style={{ gap: spacing.sm }}>
            <Text style={[typography.bodyStrong, { color: colors.text.primary }]}>
              {t('events.search.range.label')}
            </Text>
            <GelSegmented
              kind="choice"
              accessibilityLabel={t('events.search.range.label')}
              value={String(range)}
              onChange={(value) => setRange(Number(value) as SearchRange)}
              options={RANGES.map((days) => ({
                value: String(days),
                label: t(`events.search.range.days${days}`),
              }))}
            />
          </View>

          <View style={{ gap: spacing.xs }}>
            <View style={[styles.nearRow, { gap: spacing.md, minHeight: touch.min }]}>
              <Text style={[typography.bodyStrong, styles.title, { color: colors.text.primary }]}>
                {t('events.search.near.label')}
              </Text>
              <Switch
                accessibilityLabel={t('events.search.near.label')}
                value={nearShown}
                disabled={denied}
                // iOS only sets the native prop: screen readers and tests read the state.
                accessibilityState={{ disabled: denied }}
                onValueChange={toggleNear}
                hitSlop={{
                  top: Math.ceil((touch.min - SWITCH_HEIGHT) / 2),
                  bottom: Math.ceil((touch.min - SWITCH_HEIGHT) / 2),
                }}
                trackColor={{ false: colors.text.secondary, true: colors.gel.body[0] }}
                // Off, the solid glass reads on the text.secondary track (≥ 3:1 in every theme).
                thumbColor={nearShown ? colors.gel.text : colors.surface.glassSolid}
              />
            </View>
            {locationMessage && (
              <Text accessibilityLiveRegion="polite" aria-live="polite" style={secondary}>
                {locationMessage}
              </Text>
            )}
          </View>
        </View>
      </GlassPanel>

      {!isError && data !== undefined && data.length > 0 && (
        <Text
          accessibilityLiveRegion="polite"
          aria-live="polite"
          style={[typography.bodyStrong, { color: colors.text.primary }]}
        >
          {t('events.search.results', { count: data.length })}
        </Text>
      )}
    </>
  );

  // The same list and header for both tabs: `top` (title and tabs) stays the first child, so
  // switching tabs never unmounts the tab the person just pressed (WCAG 2.4.3).
  const header = (
    <View style={{ gap: spacing.md }}>
      {top}
      {tab === 'all' ? searchControls : null}
    </View>
  );

  function renderEmpty() {
    if (isLoading) return <StatusPanel state="loading" texts={statusTexts} />;
    if (isError) {
      return (
        <StatusPanel
          state="error"
          texts={statusTexts}
          code={error.code}
          onRetry={error.retryable ? () => void refetch() : undefined}
        />
      );
    }
    return (
      <GlassPanel>
        <Text
          accessibilityLiveRegion="polite"
          aria-live="polite"
          style={[typography.body, { color: colors.text.primary }]}
        >
          {t('events.search.empty')}
        </Text>
      </GlassPanel>
    );
  }

  function renderRow(item: ClassifiedEvent, distance?: number): ReactElement {
    return (
      // Glass without blur: a BlurView per row is too heavy for a long list.
      <View
        style={[
          styles.row,
          {
            backgroundColor: reduceTransparency ? colors.surface.glassSolid : colors.surface.glass,
            borderColor: colors.surface.glassBorder,
            borderRadius: radii.lg,
            padding: spacing.md,
          },
        ]}
      >
        <EventRow
          event={item}
          distanceKm={distance}
          onPress={() => setSelected(item)}
          subscribed={followed.has(item.id)}
          onToggleSubscription={() => toggleFollow(item)}
          subscriptionError={rowErrors[item.id]}
          // Until the subscriptions arrive, the star would show a state that may be wrong.
          subscriptionDisabled={subscriptions.data === undefined}
        />
      </View>
    );
  }

  const contentStyle = [
    styles.content,
    {
      maxWidth: readingMaxWidth,
      gap: spacing.md,
      paddingTop: insets.top + spacing.lg,
      paddingBottom: tabBarInset + spacing.lg,
      paddingLeft: insets.left + spacing.md,
      paddingRight: insets.right + spacing.md,
    },
  ];

  const onAll = tab === 'all';
  // While the results of the previous filters are shown, the new ones are on their way.
  const busy = onAll && isPlaceholderData;

  return (
    <SkyBackground>
      {/* The list keeps its place in the tree when the side panel opens: it is never mounted
          again, so the filters and the scroll stay (TG-671). */}
      <View style={[styles.fill, wide && styles.wideRow]}>
        <FlatList
          style={styles.fill}
          data={onAll ? events : mine.events}
          keyExtractor={(event) => event.id}
          ListHeaderComponent={header}
          ListEmptyComponent={onAll ? renderEmpty() : mine.empty}
          renderItem={({ item }) =>
            renderRow(
              item,
              // «Mine» has no distance; the results of the previous filters may not be the ones
              // near the device.
              onAll && near && item.location && !isPlaceholderData
                ? distanceKm(near, item.location)
                : undefined,
            )
          }
          contentContainerStyle={contentStyle}
          accessibilityState={{ busy }}
          aria-busy={busy}
          showsVerticalScrollIndicator={false}
        />
        {wide && (
          // Above the floating tab bar, whose height already has the bottom safe area. Only while
          // the tab is on top: the tab stays mounted under other screens, and the panel would
          // take their Escape (web) and back button (Android).
          <View style={{ paddingBottom: Math.max(0, tabBarInset - insets.bottom) }}>
            <EventSheet
              side
              event={focused ? selected : null}
              onClose={closeSheet}
              {...sheetActions}
            />
          </View>
        )}
      </View>
      {/* On phones the sheet is a Modal, over every screen: it hides while another screen is on
          top and comes back, with the same event, on going back (as on the map, TG-352). */}
      {!wide && (
        <EventSheet event={focused ? selected : null} onClose={closeSheet} {...sheetActions} />
      )}
    </SkyBackground>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', alignSelf: 'center' },
  fill: { flex: 1 },
  wideRow: { flexDirection: 'row' },
  row: { borderWidth: 1 },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  title: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  nearRow: { flexDirection: 'row', alignItems: 'center' },
});
