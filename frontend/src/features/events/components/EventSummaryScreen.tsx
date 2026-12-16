import { type ComponentRef, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Text, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { readingMaxWidth, useTheme } from '../../../shared/theme';
import { GlassPanel, SkyBackground, StatusPanel, TopBar } from '../../../shared/ui';
import { useGoBack } from '../../navigation/useGoBack';
import { useFocusOnWeb } from '../details/useFocusOnWeb';
import { useEventSheetActions } from '../hooks/useEventSheetActions';
import { useEventSummary } from '../hooks/useEventSummary';
import { EventSummaryContent } from './EventSummaryContent';

export function EventSummaryScreen({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const { spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const goBack = useGoBack();
  const [barBottom, setBarBottom] = useState(0);
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  const summary = useEventSummary(eventId);
  const actions = useEventSheetActions();
  useFocusOnWeb(titleRef, summary.status === 'ready');
  const texts = {
    loadingLabel: t('events.loading'),
    retry: t('events.retry'),
    retryHint: t('events.retryHint'),
  };
  return (
    <SkyBackground>
      <TopBar
        title={t('events.summary.title')}
        testID="event-summary-top-bar"
        onBack={goBack}
        onLayout={setBarBottom}
      />
      {summary.status === 'ready' ? (
        <View
          testID="event-summary-column"
          style={[
            styles.column,
            {
              maxWidth: readingMaxWidth,
              paddingTop: barBottom + spacing.md,
              paddingBottom: insets.bottom + spacing.md,
              paddingLeft: insets.left + spacing.md,
              paddingRight: insets.right + spacing.md,
            },
          ]}
        >
          <GlassPanel action fill>
            <EventSummaryContent
              event={summary.event}
              titleRef={titleRef}
              onShowChat={actions.onShowChat}
              onShowZones={actions.onShowZones}
              onShowOutings={actions.onShowOutings}
              onShowDetails={actions.onShowDetails}
            />
          </GlassPanel>
        </View>
      ) : (
        <View style={[styles.status, { paddingTop: barBottom }]}>
          {summary.status === 'loading' ? (
            <StatusPanel state="loading" texts={texts} />
          ) : (
            <StatusPanel
              state="error"
              code={summary.status === 'missing' ? 'EVENT_NOT_FOUND' : summary.error.code}
              onRetry={
                summary.status === 'error' && summary.error.retryable ? summary.refetch : undefined
              }
              texts={texts}
            />
          )}
        </View>
      )}
    </SkyBackground>
  );
}

const styles = StyleSheet.create({
  column: { flex: 1, width: '100%', alignSelf: 'center' },
  status: { flex: 1 },
});
