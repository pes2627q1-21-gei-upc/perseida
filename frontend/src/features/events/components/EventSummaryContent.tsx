import { type ComponentRef, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { errorMessage } from '../../../shared/errors';
import { safeHttpsUrl } from '../../../shared/security/safeUrl';
import { useTheme } from '../../../shared/theme';
import { GelButton } from '../../../shared/ui';
import { EventPhotoCarousel } from '../../posts/components/EventPhotoCarousel';
import { type ClassifiedEvent, hasEnded } from '../classifyEvents';
import { formatEventDateTime, formatEventWhere } from '../formatEvent';
import {
  useMySubscriptions,
  useSubscriptionErrors,
  useToggleSubscription,
} from '../hooks/useSubscriptions';
import { EventActionBar } from './EventActionBar';
import { EventOrb } from './EventOrb';
import { SubscriptionError, SubscriptionStar } from './SubscriptionStar';

function DateRow({ label, value }: { label: string; value: string }) {
  const { colors, spacing, typography } = useTheme();
  return (
    <View style={[styles.dateRow, { gap: spacing.md }]}>
      <Text style={[typography.caption, { minWidth: spacing.xxl, color: colors.text.secondary }]}>
        {label}
      </Text>
      <Text style={[typography.bodyStrong, styles.dateValue, { color: colors.text.primary }]}>
        {value}
      </Text>
    </View>
  );
}

/**
 * Follows or stops following the event from its summary (issue #666): the star of the list, with
 * the same subscriptions, so both show the same state. Disabled until they arrive, since its state
 * could be wrong. A failure puts the star back and says why below the header.
 */
function useFollow(event: ClassifiedEvent) {
  const subscriptions = useMySubscriptions();
  const toggle = useToggleSubscription();
  // The same error as the row of the list: a new try, here or there, clears it.
  const error = useSubscriptionErrors().get(event.id);
  const subscribed = subscriptions.data?.some((item) => item.id === event.id) ?? false;

  function press() {
    toggle.mutate({ event, subscribed: !subscribed });
  }

  return {
    subscribed,
    disabled: subscriptions.data === undefined,
    error,
    press,
    // Without the subscriptions the star stays disabled: the summary says why (review of #218).
    unavailable: subscriptions.isError && subscriptions.data === undefined ? subscriptions : null,
  };
}

/**
 * Why the star is disabled when the subscriptions failed, with a retry if it may work. Inline in
 * the sheet, which is already glass: no panel of its own, and it never grows (review of #218).
 */
function SubscriptionsUnavailable({
  subscriptions,
}: {
  subscriptions: NonNullable<ReturnType<typeof useFollow>['unavailable']>;
}) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const { error } = subscriptions;
  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={[typography.caption, { color: colors.text.secondary }]}>
        {t('events.subscription.unavailable')}
      </Text>
      <SubscriptionError message={errorMessage(t, error.code, error.retryable)} />
      {error.retryable ? (
        <GelButton
          label={t('events.retry')}
          accessibilityHint={t('events.retryHint')}
          onPress={() => void subscriptions.refetch()}
        />
      ) : null}
    </View>
  );
}

export function EventSummaryContent({
  event,
  onShowOutings,
  onShowChat,
  onShowZones,
  onShowDetails,
  titleRef,
}: {
  event: ClassifiedEvent;
  onShowOutings?: (eventId: string) => void;
  onShowChat?: (eventId: string) => void;
  onShowZones?: (eventId: string) => void;
  onShowDetails?: (eventId: string) => void;
  titleRef?: Ref<ComponentRef<typeof Text>>;
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const { colors, spacing, typography } = theme;
  const source = safeHttpsUrl(event.source_url);
  const follow = useFollow(event);
  const ended = hasEnded(event);
  return (
    <View style={styles.fill}>
      <View style={[styles.header, { gap: spacing.md, marginBottom: spacing.md }]}>
        <EventOrb category={event.category} active={!ended && event.status === 'active'} />
        <View style={[styles.headerText, { gap: spacing.xs }]}>
          <Text
            ref={titleRef}
            accessibilityRole="header"
            style={[typography.title, { color: colors.text.primary }]}
          >
            {event.title}
          </Text>
          {ended && (
            <Text style={[typography.caption, { color: colors.text.secondary }]}>
              {t('events.status.ended')}
            </Text>
          )}
        </View>
        <SubscriptionStar
          title={event.title}
          subscribed={follow.subscribed}
          // An ended event cannot be followed, only unfollowed.
          disabled={follow.disabled || (ended && !follow.subscribed)}
          onPress={follow.press}
        />
      </View>
      <ScrollView style={styles.fill} contentContainerStyle={{ gap: spacing.md }}>
        <SubscriptionError message={follow.error} />
        {follow.unavailable && <SubscriptionsUnavailable subscriptions={follow.unavailable} />}
        <View style={{ gap: spacing.xs }}>
          <DateRow
            label={t('events.sheet.start')}
            value={formatEventDateTime(event.starts_at, i18n.language)}
          />
          <DateRow
            label={t('events.sheet.end')}
            value={formatEventDateTime(event.ends_at, i18n.language)}
          />
          <Text
            style={[typography.caption, { marginTop: spacing.sm, color: colors.text.secondary }]}
          >
            {formatEventWhere(event.location, t, i18n.language)}
          </Text>
        </View>
        <Text style={[typography.body, { color: colors.text.primary }]}>{event.summary}</Text>
        {source && (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={t('events.sheet.moreInfo')}
            onPress={() => {
              Linking.openURL(source).catch(() => undefined);
            }}
            style={[styles.link, { minHeight: theme.touch.min }]}
          >
            <Text style={[typography.bodyStrong, styles.linkText, { color: colors.brand }]}>
              {t('events.sheet.moreInfo')}
            </Text>
          </Pressable>
        )}
        <EventPhotoCarousel eventId={event.id} />
      </ScrollView>
      <View testID="event-action-bar-slot" style={{ marginTop: spacing.xs }}>
        <EventActionBar
          eventId={event.id}
          onShowChat={onShowChat}
          onShowZones={onShowZones}
          onShowOutings={onShowOutings}
          onShowDetails={onShowDetails}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center' },
  headerText: { flex: 1 },
  dateRow: { flexDirection: 'row', alignItems: 'baseline' },
  dateValue: { flex: 1 },
  link: { justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { textDecorationLine: 'underline' },
});
