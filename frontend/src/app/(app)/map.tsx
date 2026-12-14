import { useIsFocused, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';

import {
  type ClassifiedEvent,
  type EventFilter,
  filterEvents,
  statusOn,
} from '../../features/events/classifyEvents';
import type { EventCategory, SearchRange } from '../../features/events/api/getEvents';
import { EventMap } from '../../features/events/components/EventMap';
import { EventSheet } from '../../features/events/components/EventSheet';
import { MapStatus } from '../../features/events/components/MapStatus';
import { MAP_EVENT_CATEGORIES, MapControls } from '../../features/events/components/MapControls';
import { MapTopBar } from '../../features/events/components/MapTopBar';
import { toMapMarkers, toOutingMarkers } from '../../features/events/eventMarkers';
import { describeEvent } from '../../features/events/formatEvent';
import { useEventSearch } from '../../features/events/hooks/useEventSearch';
import { useEventSheetActions } from '../../features/events/hooks/useEventSheetActions';
import { useMapEvents } from '../../features/events/hooks/useEvents';
import { useReminderEvent } from '../../features/events/hooks/useReminderEvent';
import { useMySubscriptions } from '../../features/events/hooks/useSubscriptions';
import { useIsWide } from '../../features/events/useIsWide';
import type { Outing } from '../../features/outings/api/outings';
import { describeOuting } from '../../features/outings/formatOuting';
import { useLoadAllPages, useOutings } from '../../features/outings/hooks/useOutings';
import { useDeviceLocation } from '../../shared/location/useDeviceLocation';
import { errorMessage } from '../../shared/errors';
import { UpdatedAt } from '../../shared/offline/UpdatedAt';
import { SkyBackground } from '../../shared/ui';

const NO_EVENTS: ClassifiedEvent[] = [];
const NO_OUTINGS: Outing[] = [];
const ALL_OUTINGS = {};

/**
 * Events map (TG-52): active and upcoming events with a location, as glass orbs on a map,
 * filtered by Active | Upcoming | Outings | All (All by default), with agenda filters and
 * Favorites layered on events. The outings (TG-646) are markers of their own with Outings and
 * All; a failure of the outings only warns in the controls with All and is the error with Outings.
 * The loading and error states follow the data the filter shows. A marker opens the summary sheet.
 * The map is the only view (TG-728): the list of the events, also the ones visible from anywhere,
 * is in the Agenda, and the "no location" state points there. Title on top, controls at the bottom;
 * loading, empty and error states float over the map. On wide screens the summary sits beside the
 * map. The page only orchestrates: data comes from the hooks.
 */
export default function MapScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const focused = useIsFocused();
  const [filter, setFilter] = useState<EventFilter>('all');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [selectedOutingId, setSelectedOutingId] = useState<string | null>(null);
  const [categories, setCategories] = useState<EventCategory[]>([]);
  const [range, setRange] = useState<SearchRange>(30);
  const [nearOn, setNearOn] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const { data, dataUpdatedAt, error: eventsError, isFetching, refetch } = useMapEvents();
  const outingsQuery = useOutings(ALL_OUTINGS);
  const location = useDeviceLocation();
  const subscriptions = useMySubscriptions();
  useLoadAllPages(outingsQuery);
  const wide = useIsWide();

  const outings = useMemo(
    () => outingsQuery.data?.pages.flatMap((page) => page.outings) ?? NO_OUTINGS,
    [outingsQuery.data],
  );
  const nearShown = nearOn && (location.status === 'locating' || location.status === 'granted');
  const near = nearShown ? location.position : null;
  const locationMessage = {
    idle: undefined,
    granted: undefined,
    locating: nearOn ? t('events.search.near.locating') : undefined,
    denied: t('events.search.near.denied'),
    unavailable: t('events.search.near.unavailable'),
  }[location.status];
  const onlyOutings = filter === 'outings' && !favoritesOnly;
  const withOutings = !favoritesOnly && (onlyOutings || filter === 'all');
  const searchEnabled =
    !onlyOutings && (categories.length > 0 || range !== 30 || near !== null || favoritesOnly);
  const search = useEventSearch({ categories, range, near }, searchEnabled);
  const searchData =
    search.data !== undefined && !search.isPlaceholderData ? search.data : undefined;
  const searchedEvents = useMemo(
    () => (searchData ?? []).map((event) => ({ ...event, status: statusOn(event, new Date()) })),
    [searchData],
  );
  const followedIds = useMemo(
    () => new Set(subscriptions.data?.map((event) => event.id) ?? []),
    [subscriptions.data],
  );
  const filteredSearchEvents = useMemo(
    () =>
      favoritesOnly ? searchedEvents.filter((event) => followedIds.has(event.id)) : searchedEvents,
    [favoritesOnly, followedIds, searchedEvents],
  );
  const events = useMemo(
    () =>
      filter === 'outings'
        ? NO_EVENTS
        : searchEnabled
          ? filteredSearchEvents.filter((event) => filter === 'all' || event.status === filter)
          : data
            ? filterEvents(data, filter)
            : NO_EVENTS,
    [data, filter, filteredSearchEvents, searchEnabled],
  );
  const markers = useMemo(
    () => [
      ...toMapMarkers(events, (event) => describeEvent(event, t)),
      ...(withOutings
        ? toOutingMarkers(outings, (outing) => describeOuting(outing, t, i18n.language))
        : []),
    ],
    [events, outings, withOutings, t, i18n.language],
  );
  // A failure of the outings only warns in the controls with the All filter; with Outings it is the error.
  const outingsError = withOutings ? outingsQuery.error : null;
  const outingsWarning = outingsError
    ? errorMessage(t, outingsError.code, outingsError.retryable)
    : undefined;
  const selectedEvent = useMemo(
    () =>
      selectedEventId
        ? (data?.all.find((event) => event.id === selectedEventId) ??
          searchedEvents.find((event) => event.id === selectedEventId) ??
          null)
        : null,
    [data?.all, searchedEvents, selectedEventId],
  );
  const selectedOuting = useMemo(
    () =>
      selectedOutingId ? (outings.find((outing) => outing.id === selectedOutingId) ?? null) : null,
    [outings, selectedOutingId],
  );
  const closeSheet = useCallback(() => {
    setSelectedEventId(null);
    setSelectedOutingId(null);
  }, []);
  const selectMapItem = useCallback(
    (id: string) => {
      const eventId =
        events.find((item) => item.id === id)?.id ?? data?.all.find((item) => item.id === id)?.id;
      if (eventId) {
        setSelectedEventId(eventId);
        setSelectedOutingId(null);
        return;
      }
      const outingId = outings.find((item) => item.id === id)?.id;
      if (outingId) {
        setSelectedEventId(null);
        setSelectedOutingId(outingId);
      }
    },
    [data?.all, events, outings],
  );
  const openReminder = useCallback((event: ClassifiedEvent) => {
    setSelectedEventId(event.id);
    setSelectedOutingId(null);
  }, []);
  const sheetActions = useEventSheetActions();
  // A reminder tap lands here with ?eventId=: open that event, or say it is no longer available
  // (it may exist but be over).
  const reminder = useReminderEvent({
    events: data?.all,
    isFetching,
    refetch,
    onOpen: openReminder,
    onUnavailable: closeSheet,
  });
  const subscriptionError = subscriptions.isError ? subscriptions.error : undefined;
  const retrySubscriptions = subscriptionError?.retryable
    ? () => void subscriptions.refetch()
    : undefined;

  useEffect(() => {
    if (locationMessage && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(locationMessage);
    }
  }, [locationMessage]);

  // The Outings filter does not need the events: it waits for, and fails with, the outings.
  const source = onlyOutings
    ? outingsQuery
    : searchEnabled
      ? {
          data: searchData,
          error: search.error ?? undefined,
          isFetching: search.isFetching,
          refetch: search.refetch,
        }
      : { data, error: eventsError, isFetching, refetch };
  const shown = events.length + (withOutings ? outings.length : 0);
  let status: ReactNode = null;
  if (reminder.status === 'error' && reminder.error) {
    status = (
      <MapStatus
        state="error"
        code={reminder.error.code}
        onRetry={reminder.error.retryable ? reminder.retry : undefined}
      />
    );
  } else if (reminder.status === 'checking') {
    status = <MapStatus state="loading" />;
  } else if (reminder.notFound) {
    status = (
      <MapStatus state="error" code="REMINDER_EVENT_UNAVAILABLE" onDismiss={reminder.dismiss} />
    );
  } else if (!source.data) {
    // A retry shows the loading state again until the new answer arrives.
    status =
      source.error && !source.isFetching ? (
        <MapStatus
          state="error"
          code={source.error.code}
          onRetry={source.error.retryable ? () => void source.refetch() : undefined}
        />
      ) : (
        <MapStatus state="loading" />
      );
  } else if (withOutings && !onlyOutings && !outingsQuery.data && !outingsError) {
    // With All, empty or "no location" only once the outings have answered too; a failure of
    // the outings does not hold the events back (it only warns in the controls).
    status = <MapStatus state="loading" />;
  } else if (shown === 0) {
    status = (
      <MapStatus
        state="empty"
        message={searchEnabled ? t('events.search.empty') : t(`events.empty.${filter}`)}
      />
    );
  } else if (markers.length === 0) {
    // The ones without a location are in the Agenda (TG-728).
    status = <MapStatus state="noLocation" onShowAgenda={() => router.push('/events')} />;
  }

  function goBack() {
    // Opened from a link there is nowhere to go back to: go home instead.
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  function toggleCategory(category: EventCategory) {
    setCategories((chosen) =>
      MAP_EVENT_CATEGORIES.filter((item) =>
        item === category ? !chosen.includes(item) : chosen.includes(item),
      ),
    );
  }

  function toggleNear(enabled: boolean) {
    setNearOn(enabled);
    if (enabled) void location.request();
  }

  return (
    <SkyBackground>
      <View style={[StyleSheet.absoluteFill, wide && styles.row]}>
        <View style={styles.fill}>
          <MapTopBar onBack={goBack} />
          <View style={styles.fill}>
            <View testID="map-area" style={styles.fill}>
              <EventMap markers={markers} label={t('events.map.label')} onSelect={selectMapItem} />
            </View>
            {status}
          </View>
          <UpdatedAt
            at={
              onlyOutings
                ? outingsQuery.dataUpdatedAt
                : searchEnabled
                  ? search.dataUpdatedAt
                  : data
                    ? dataUpdatedAt
                    : 0
            }
          />
          <MapControls
            filter={filter}
            onFilterChange={setFilter}
            categories={categories}
            onCategoryToggle={toggleCategory}
            range={range}
            onRangeChange={setRange}
            nearOn={nearShown}
            onNearChange={toggleNear}
            nearDisabled={location.status === 'denied'}
            locationMessage={locationMessage}
            favoritesOnly={favoritesOnly}
            onFavoritesChange={setFavoritesOnly}
            favoritesDisabled={subscriptions.data === undefined}
            subscriptionsError={subscriptionError}
            onRetrySubscriptions={retrySubscriptions}
            outingsWarning={outingsWarning}
          />
        </View>
        {wide && (
          <EventSheet
            side
            event={selectedEvent}
            outing={selectedOuting}
            onClose={closeSheet}
            {...sheetActions}
          />
        )}
      </View>
      {/* On phones the sheet is a Modal, over every screen: it hides while another screen is
          on top and comes back, with the same event, on going back to the map (TG-352). */}
      {!wide && (
        <EventSheet
          event={focused ? selectedEvent : null}
          outing={focused ? selectedOuting : null}
          onClose={closeSheet}
          {...sheetActions}
        />
      )}
    </SkyBackground>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row' },
});
