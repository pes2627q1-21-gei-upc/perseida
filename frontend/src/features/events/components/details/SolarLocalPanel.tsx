import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Linking,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { errorMessage } from '../../../../shared/errors';
import {
  type LocationStatus,
  useDeviceLocation,
} from '../../../../shared/location/useDeviceLocation';
import { useTheme } from '../../../../shared/theme';
import { GelButton, QuietButton } from '../../../../shared/ui';
import { solarLocalSpecs } from '../../details/instrumentSpecs';
import { useEventDetails } from '../../hooks/useEventDetails';
import { FlatGlass } from './FlatGlass';
import { InstrumentGrid } from './InstrumentGrid';
import { cardOf } from './instrumentCards';
import { SectionHeading } from './SectionHeading';

/** What the request of the data from the place says. */
export type LocalState = 'pending' | 'error' | 'empty' | 'data';

export type PanelView =
  | 'needsLocation'
  | 'locating'
  | 'denied'
  | 'deniedAgain'
  | 'unavailable'
  | 'loading'
  | 'error'
  | 'notVisible'
  | 'data';

const GRANTED_VIEW: Record<LocalState, PanelView> = {
  pending: 'loading',
  error: 'error',
  empty: 'notVisible',
  data: 'data',
};

/**
 * What the panel shows. It waits for a deliberate location action; once it has the position, it
 * shows what the request of the local data says. After asking again for the permission and being
 * refused the OS will not ask a second time: the only way left is the settings (`deniedAgain`).
 */
export function panelView({
  status,
  askedAgain,
  local,
}: {
  status: LocationStatus;
  askedAgain: boolean;
  local: LocalState;
}): PanelView {
  switch (status) {
    case 'idle':
      return 'needsLocation';
    case 'locating':
      return 'locating';
    case 'denied':
      return askedAgain ? 'deniedAgain' : 'denied';
    case 'unavailable':
      return 'unavailable';
    case 'granted':
      return GRANTED_VIEW[local];
  }
}

/** A message read out as it appears: Android reads the live region, iOS needs the announcement. */
function PanelMessage({ message, children }: { message: string; children?: ReactNode }) {
  const { colors, spacing, typography } = useTheme();
  // Visual only, not mutated.
  // Stryker disable all
  const look = {
    content: { gap: spacing.md },
    text: [typography.body, { color: colors.text.primary }],
  };
  // Stryker restore all

  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  return (
    <FlatGlass>
      <View style={look.content}>
        <Text accessibilityLiveRegion="polite" style={look.text}>
          {message}
        </Text>
        {children}
      </View>
    </FlatGlass>
  );
}

/**
 * What a solar eclipse looks like from where the person is (TG-55): it asks for the location
 * after the person asks to use their location (only on the page of a solar eclipse) and asks the
 * API for the data from there.
 * It never blocks the page: the global data is shown whatever happens here. Without the
 * position it says why it is needed, and with it refused offers to ask again and then the
 * settings.
 */
export function SolarLocalPanel({ eventId }: { eventId: string }) {
  const { t, i18n } = useTranslation();
  const { colors, spacing } = useTheme();
  const { status, position, request } = useDeviceLocation();
  const [askedAgain, setAskedAgain] = useState(false);
  // Nothing is asked of the API until the position is known.
  const details = useEventDetails(position ? eventId : undefined, position);

  const cards =
    details.data?.category === 'solar' ? solarLocalSpecs(details.data, t, i18n.language) : [];
  let local: LocalState = 'data';
  if (details.isError) local = 'error';
  else if (details.isPending) local = 'pending';
  else if (cards.length === 0) local = 'empty';
  const view = panelView({ status, askedAgain, local });

  const askAgain = () => {
    setAskedAgain(true);
    void request();
  };
  const openSettings = () => {
    if (Platform.OS !== 'web') void Linking.openSettings().catch(() => undefined);
  };
  const error = details.error;

  // Visual only, not mutated.
  // Stryker disable all
  const look = { panel: { gap: spacing.md } };
  // Stryker restore all

  return (
    <View style={look.panel}>
      <SectionHeading title={t('events.details.local.title')} />
      {view === 'data' && (
        <InstrumentGrid
          groups={[{ key: 'local', heading: null, cards: cards.map((spec) => cardOf(spec)) }]}
        />
      )}
      {view === 'needsLocation' && (
        <GelButton label={t('events.details.local.useLocation')} onPress={() => void request()} />
      )}
      {(view === 'locating' || view === 'loading') && (
        <FlatGlass>
          <View style={styles.center}>
            <ActivityIndicator
              size="large"
              color={colors.text.primary}
              accessibilityLabel={t(
                view === 'locating'
                  ? 'events.details.local.locating'
                  : 'events.details.local.loading',
              )}
            />
          </View>
        </FlatGlass>
      )}
      {(view === 'denied' || view === 'deniedAgain') && (
        <PanelMessage
          message={t(
            view === 'deniedAgain' && Platform.OS === 'web'
              ? 'events.details.local.browserSettingsHint'
              : 'events.details.local.denied',
          )}
        >
          {view === 'denied' ? (
            <GelButton label={t('events.details.local.ask')} onPress={askAgain} />
          ) : Platform.OS === 'web' ? null : (
            <QuietButton label={t('events.details.local.openSettings')} onPress={openSettings} />
          )}
        </PanelMessage>
      )}
      {view === 'unavailable' && (
        <PanelMessage message={t('events.details.local.unavailable')}>
          <GelButton
            label={t('events.details.retry')}
            accessibilityHint={t('events.details.retryHint')}
            onPress={() => void request()}
          />
        </PanelMessage>
      )}
      {view === 'notVisible' && <PanelMessage message={t('events.details.local.notVisible')} />}
      {view === 'error' && error && (
        <PanelMessage message={errorMessage(t, error.code, error.retryable)}>
          {error.retryable && (
            <GelButton
              label={t('events.details.retry')}
              accessibilityHint={t('events.details.retryHint')}
              onPress={() => void details.refetch()}
            />
          )}
        </PanelMessage>
      )}
    </View>
  );
}

// Visual styles, not mutated.
// Stryker disable all
const styles = StyleSheet.create({
  center: { alignItems: 'center' },
});
