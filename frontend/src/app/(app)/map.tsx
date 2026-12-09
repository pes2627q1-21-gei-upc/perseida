import { useIsFocused, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import {
  type ClassifiedEvent,
  type EventFilter,
  filterEvents,
} from '../../features/events/classifyEvents';
import { EventMap } from '../../features/events/components/EventMap';
import { EventSheet } from '../../features/events/components/EventSheet';
import { MapStatus } from '../../features/events/components/MapStatus';
import { MapControls } from '../../features/events/components/MapControls';
import { MapTopBar } from '../../features/events/components/MapTopBar';
import { toMapMarkers, toOutingMarkers } from '../../features/events/eventMarkers';
import { describeEvent } from '../../features/events/formatEvent';
import { useEventSheetActions } from '../../features/events/hooks/useEventSheetActions';
import { useMapEvents } from '../../features/events/hooks/useEvents';
import { useReminderEvent } from '../../features/events/hooks/useReminderEvent';
import { useIsWide } from '../../features/events/useIsWide';
import type { Outing } from '../../features/outings/api/outings';
import { describeOuting } from '../../features/outings/formatOuting';
import { useLoadAllPages, useOutings } from '../../features/outings/hooks/useOutings';
import { errorMessage } from '../../shared/errors';
import { UpdatedAt } from '../../shared/offline/UpdatedAt';
import { SkyBackground } from '../../shared/ui';

const NO_EVENTS: ClassifiedEvent[] = [];
const NO_OUTINGS: Outing[] = [];
const ALL_OUTINGS = {};

/**
 * Events map (TG-52): active and upcoming events with a location, as glass orbs on a map,
 * filtered by Active | Upcoming | Outings | All (All by default). The outings (TG-646) are
 * markers of their own with Outings and All; a failure of the outings only warns in the controls
 * with All and is the error with Outings. The loading and error states follow the data the
 * filter shows. A marker opens the summary sheet. The map is the only view (TG-728): the list of
 * the events, also the ones visible from anywhere, is in the Agenda, and the "no location" state
 * points there. Title on top, the controls at the bottom; loading, empty and error states float
 * over the map. On wide screens the summary sits beside the map. The page only orchestrates:
 * data comes from the hook.
 */
export default function MapScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const focused = useIsFocused();
  const [filter, setFilter] = useState<EventFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { data, dataUpdatedAt, error: eventsError, isFetching, refetch } = useMapEvents();
  const outingsQuery = useOutings(ALL_OUTINGS);
  useLoadAllPages(outingsQuery);
  const wide = useIsWide();

  const outings = useMemo(
    () => outingsQuery.data?.pages.flatMap((page) => page.outings) ?? NO_OUTINGS,
    [outingsQuery.data],
  );
  const onlyOutings = filter === 'outings';
  const withOutings = onlyOutings || filter === 'all';
  const events = data ? filterEvents(data, filter) : NO_EVENTS;
  const markers = useMemo(
    () => [
      ...toMapMarkers(events, (event) => describeEvent(event, t)),
      ...(withOutings
        ? toOutingMarkers(outings, (outing) => describeOuting(outing, t, i18n.language))
        : []),
    ],
    [events, outings, withOutings, t, i18n.language],
  );
  // Looked up in every event and outing, so the sheet stays open if the filter changes behind it.
  const selected = data?.all.find((event) => event.id === selectedId) ?? null;
  // A failure of the outings only warns in the controls with the All filter; with Outings it is the error.
  const outingsError = withOutings ? outingsQuery.error : null;
  const outingsWarning = outingsError
    ? errorMessage(t, outingsError.code, outingsError.retryable)
    : undefined;
  const selectedOuting = outings.find((outing) => outing.id === selectedId) ?? null;
  const closeSheet = useCallback(() => setSelectedId(null), []);
  const sheetActions = useEventSheetActions();
  // A reminder tap lands here with ?eventId=: open that event, or say it is no longer available
  // (it may exist but be over).
  const reminder = useReminderEvent({
    events: data?.all,
    isFetching,
    refetch,
    onOpen: setSelectedId,
    onUnavailable: closeSheet,
  });

  // The Outings filter does not need the events: it waits for, and fails with, the outings.
  const source = onlyOutings ? outingsQuery : { data, error: eventsError, isFetching, refetch };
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
    status = <MapStatus state="empty" message={t(`events.empty.${filter}`)} />;
  } else if (markers.length === 0) {
    // The ones without a location are in the Agenda (TG-728).
    status = <MapStatus state="noLocation" onShowAgenda={() => router.push('/events')} />;
  }

  function goBack() {
    // Opened from a link there is nowhere to go back to: go home instead.
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  return (
    <SkyBackground>
      <View style={[StyleSheet.absoluteFill, wide && styles.row]}>
        <View style={styles.fill}>
          <MapTopBar onBack={goBack} />
          <View style={styles.fill}>
            <View testID="map-area" style={styles.fill}>
              <EventMap markers={markers} label={t('events.map.label')} onSelect={setSelectedId} />
            </View>
            {status}
          </View>
          <UpdatedAt at={onlyOutings ? outingsQuery.dataUpdatedAt : data ? dataUpdatedAt : 0} />
          <MapControls filter={filter} onFilterChange={setFilter} outingsWarning={outingsWarning} />
        </View>
        {wide && (
          <EventSheet
            side
            event={selected}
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
          event={focused ? selected : null}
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
