import { type ComponentRef, type RefObject, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, type Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { readingMaxWidth, useTheme } from '../../../../shared/theme';
import { SkyBackground, StatusPanel, TopBar } from '../../../../shared/ui';
import { useGoBack } from '../../../navigation/useGoBack';
import { useTabBarInset } from '../../../navigation/useTabBarInset';
import type { EventDetails } from '../../api/getEventDetails';
import { heroModel } from '../../details/heroModel';
import { instrumentSpecs } from '../../details/instrumentSpecs';
import { useFocusOnWeb } from '../../details/useFocusOnWeb';
import { useEventDetails } from '../../hooks/useEventDetails';
import { useMapEvents } from '../../hooks/useEvents';
import { EventHero } from './EventHero';
import { ExplanationCard } from './ExplanationCard';
import { InstrumentGrid } from './InstrumentGrid';
import { cardOf } from './instrumentCards';
import { PhaseDisc } from './PhaseDisc';
import { Reveal } from './Reveal';
import { SectionHeading } from './SectionHeading';
import { SolarLocalPanel } from './SolarLocalPanel';

export type DetailsStatus = 'missing' | 'loading' | 'error' | 'ready';

/**
 * Which of the pages it is. Without an id there is nothing to ask for: it is a sheet that does
 * not exist. Data wins over an error: a refresh that fails keeps the sheet that was loaded.
 */
export function detailsStatus({
  hasId,
  hasData,
  isError,
}: {
  hasId: boolean;
  hasData: boolean;
  isError: boolean;
}): DetailsStatus {
  if (!hasId) return 'missing';
  if (hasData) return 'ready';
  return isError ? 'error' : 'loading';
}

/** The sheet itself: head, what is seen from the place (solar), technical data, explanation. */
function Sheet({
  eventId,
  details,
  barBottom,
  titleRef,
}: {
  eventId: string;
  details: EventDetails;
  barBottom: number;
  titleRef: RefObject<ComponentRef<typeof Text> | null>;
}) {
  const { t, i18n } = useTranslation();
  const { spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarInset = useTabBarInset();
  const events = useMapEvents();

  const event = events.data?.all.find((candidate) => candidate.id === eventId);
  const hero = heroModel(event, details.category, t, i18n.language);

  // The Moon shows its phase inside the card of the illumination, drawn from the same figure.
  const disc =
    details.category === 'lunar' && details.technical_data.illumination_pct !== null ? (
      <PhaseDisc
        illuminationPct={details.technical_data.illumination_pct}
        waxing={details.technical_data.waxing}
      />
    ) : undefined;
  const cards = instrumentSpecs(details, t, i18n.language).map((spec) =>
    cardOf(spec, spec.key === 'illumination' ? disc : undefined),
  );

  // Visual only: the reading column under the bar, clear of the safe areas and the tab bar.
  // Not mutated.
  // Stryker disable all
  const look = {
    column: [
      styles.column,
      {
        maxWidth: readingMaxWidth,
        gap: spacing.lg,
        paddingTop: barBottom + spacing.md,
        paddingBottom: tabBarInset + spacing.md,
        paddingLeft: insets.left + spacing.md,
        paddingRight: insets.right + spacing.md,
      },
    ],
    section: { gap: spacing.md },
  };
  // Stryker restore all

  return (
    <ScrollView testID="event-details" contentContainerStyle={look.column}>
      {/* The head has the one blur of the page besides the bar: it does not fade in with the rest. */}
      <EventHero {...hero} category={details.category} titleRef={titleRef} />
      {details.category === 'solar' && (
        <Reveal index={1}>
          <SolarLocalPanel eventId={eventId} />
        </Reveal>
      )}
      {cards.length > 0 && (
        <Reveal index={2}>
          <InstrumentGrid
            groups={[{ key: 'data', heading: t('events.details.sectionData'), cards }]}
          />
        </Reveal>
      )}
      <Reveal index={3}>
        <View style={look.section}>
          <SectionHeading title={t('events.details.sectionExplanation')} />
          <ExplanationCard title={details.explanation.title} body={details.explanation.body} />
        </View>
      </Reveal>
    </ScrollView>
  );
}

/**
 * The technical sheet of an event (TG-55): what it is in words and its instruments, in the
 * reading column over the sky. The API only gives the sheet: the title and the dates are those
 * of the event in the lists of the app, when it is there.
 */
export function EventDetailsScreen({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const goBack = useGoBack();
  const [barBottom, setBarBottom] = useState(0);
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  const details = useEventDetails(eventId || undefined);
  const status = detailsStatus({
    hasId: eventId !== '',
    hasData: details.data !== undefined,
    isError: details.isError,
  });
  // When the page opens, on the web, the focus goes to the title (it exists once the sheet is there).
  useFocusOnWeb(titleRef, status === 'ready');
  const texts = {
    loadingLabel: t('events.details.loading'),
    retry: t('events.details.retry'),
    retryHint: t('events.details.retryHint'),
  };

  return (
    <SkyBackground>
      <TopBar
        title={t('events.details.title')}
        testID="event-details-top-bar"
        onBack={goBack}
        onLayout={setBarBottom}
      />
      {details.data && status === 'ready' ? (
        <Sheet eventId={eventId} details={details.data} barBottom={barBottom} titleRef={titleRef} />
      ) : (
        // Under the bar, like the other screens that load one thing: the way back stays.
        <View style={[styles.status, { paddingTop: barBottom }]}>
          {status === 'loading' ? (
            <StatusPanel state="loading" texts={texts} />
          ) : (
            <StatusPanel
              state="error"
              code={status === 'missing' ? 'EVENT_NOT_FOUND' : (details.error?.code ?? '')}
              onRetry={details.error?.retryable ? () => void details.refetch() : undefined}
              texts={texts}
            />
          )}
        </View>
      )}
    </SkyBackground>
  );
}

// Visual styles, not mutated.
// Stryker disable all
const styles = StyleSheet.create({
  column: { width: '100%', alignSelf: 'center' },
  status: { flex: 1 },
});
