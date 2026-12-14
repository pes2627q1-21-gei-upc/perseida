import { X } from 'phosphor-react-native';
import { type ComponentRef, type Ref, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AccessibilityInfo,
  BackHandler,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage } from '../../../shared/errors';
import { safeHttpsUrl } from '../../../shared/security/safeUrl';
import { focusRingShadow, readingMaxWidth, useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel, QuietButton } from '../../../shared/ui';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import type { Outing } from '../../outings/api/outings';
import { useEventTitle } from '../../outings/hooks/useEventTitle';
import { UserName } from '../../profile/components/UserName';
import { EventPosts } from '../../posts/components/EventPosts';
import { EventStories } from '../../stories/components/EventStories';
import type { ClassifiedEvent } from '../classifyEvents';
import { formatEventDateTime, formatEventWhere } from '../formatEvent';
import {
  useMySubscriptions,
  useSubscriptionErrors,
  useToggleSubscription,
} from '../hooks/useSubscriptions';
import { AddToCalendarButton } from './AddToCalendarButton';
import { EventOrb } from './EventOrb';
import { SubscriptionError, SubscriptionStar } from './SubscriptionStar';

/** The content scrolls inside the sheet past this share of the screen. */
const MAX_CONTENT_SHARE = 0.6;
/** The sheet rises this far as it fades in. */
const ENTER_OFFSET = 24;
interface Props {
  /** The event to show; `null` hides the sheet (unless there is an outing). */
  event: ClassifiedEvent | null;
  /** An outing to show instead of an event (TG-646). */
  outing?: Outing | null;
  onClose: () => void;
  /** Opens the page of the outing. Without it the outing has no button. */
  onOpenOuting?: (outingId: string) => void;
  /** Opens the outings of the event. Without it the sheet has no button for them. */
  onShowOutings?: (eventId: string) => void;
  /** Opens the meeting points of the event (TG-352). Without it the sheet has no button for them. */
  onShowMeetingPoints?: (eventId: string) => void;
  /** Opens the zones recommended to observe the event (TG-72). Without it the sheet has no button for them. */
  onShowZones?: (eventId: string) => void;
  /** Opens the technical sheet of the event (TG-55). Without it the sheet has no button for it. */
  onShowDetails?: (eventId: string) => void;
  /** Wide screens: a panel beside the map instead of a sheet over it. */
  side?: boolean;
  /** Extra space for floating controls over the bottom of the screen. */
  bottomInset?: number;
}

interface BodyProps {
  event: ClassifiedEvent | null;
  outing: Outing | null;
  onOpenOuting?: (outingId: string) => void;
  onClose: () => void;
  onShowOutings?: (eventId: string) => void;
  onShowMeetingPoints?: (eventId: string) => void;
  onShowZones?: (eventId: string) => void;
  onShowDetails?: (eventId: string) => void;
  /** Side panel only: the title, which takes the focus when the panel opens. */
  titleRef?: Ref<ComponentRef<typeof Text>>;
  /** Side panel: fills the height and the content scrolls inside it. */
  side?: boolean;
  bottomInset?: number;
}

function DateRow({ label, value, userId }: { label: string; value: string; userId?: string }) {
  const { colors, spacing, typography } = useTheme();
  return (
    <View style={[styles.dateRow, { gap: spacing.md }]}>
      <Text style={[typography.caption, { minWidth: spacing.xxl, color: colors.text.secondary }]}>
        {label}
      </Text>
      {userId === undefined ? (
        <Text style={[typography.bodyStrong, styles.dateValue, { color: colors.text.primary }]}>
          {value}
        </Text>
      ) : (
        // The value is the name of a user: a link to their profile (TG-669).
        <View style={[styles.dateValue, styles.linkValue]}>
          <UserName
            userId={userId}
            name={value}
            textStyle={[typography.bodyStrong, { color: colors.text.primary }]}
          />
        </View>
      )}
    </View>
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('events.sheet.close')}
      onPress={onClose}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        width: theme.touch.min,
        height: theme.touch.min,
      }}
    >
      {({ pressed }) => (
        <View
          pointerEvents="none"
          style={{
            width: theme.touch.min,
            height: theme.touch.min,
            borderRadius: theme.radii.pill,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed ? theme.colors.surface.onGlass : 'transparent',
            boxShadow: focused ? focusRingShadow(theme.colors.focusRing) : undefined,
          }}
        >
          <X size={theme.iconSizes.md} color={theme.colors.text.primary} />
        </View>
      )}
    </Pressable>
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

type EventBodyProps = Omit<BodyProps, 'event' | 'outing' | 'onOpenOuting'> & {
  event: ClassifiedEvent;
};

/** What the summary says: the same in the bottom sheet and in the side panel. */
function SheetBody({
  event,
  onClose,
  onShowOutings,
  onShowMeetingPoints,
  onShowZones,
  onShowDetails,
  titleRef,
  side = false,
}: EventBodyProps) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const { height } = useWindowDimensions();
  const { colors, spacing, typography } = theme;
  const source = safeHttpsUrl(event.source_url);
  const active = event.status === 'active';
  const follow = useFollow(event);

  return (
    <GlassPanel fill={side} solid>
      <View style={[{ gap: spacing.md }, side && styles.fill]}>
        <ScrollView
          style={side ? styles.fill : { maxHeight: height * MAX_CONTENT_SHARE }}
          contentContainerStyle={{ gap: spacing.md }}
        >
          <View style={[styles.header, { gap: spacing.md }]}>
            <EventOrb category={event.category} active={active} />
            <View style={[styles.headerText, { gap: spacing.xs }]}>
              <Text
                ref={titleRef}
                accessibilityRole="header"
                style={[typography.title, { color: colors.text.primary }]}
              >
                {event.title}
              </Text>
              <Text style={[typography.caption, { color: colors.text.secondary }]}>
                {t(`events.category.${event.category}`)}
              </Text>
              {active && (
                <Text style={[typography.caption, { color: colors.text.primary }]}>
                  {t('events.status.active')}
                </Text>
              )}
            </View>
            <SubscriptionStar
              title={event.title}
              subscribed={follow.subscribed}
              disabled={follow.disabled}
              onPress={follow.press}
            />
            <CloseButton onClose={onClose} />
          </View>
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
          </View>
          <Text style={[typography.body, { color: colors.text.primary }]}>{event.summary}</Text>
          <Text style={[typography.caption, { color: colors.text.secondary }]}>
            {formatEventWhere(event.location, t, i18n.language)}
          </Text>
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
          <AddToCalendarButton eventId={event.id} />
          {onShowOutings && (
            <QuietButton
              emphasized
              label={t('events.sheet.outings')}
              onPress={() => onShowOutings(event.id)}
            />
          )}
          {onShowMeetingPoints && (
            <QuietButton
              emphasized
              label={t('events.sheet.meetingPoints')}
              onPress={() => onShowMeetingPoints(event.id)}
            />
          )}
          {onShowZones && (
            <QuietButton
              emphasized
              label={t('events.sheet.zones')}
              onPress={() => onShowZones(event.id)}
            />
          )}
          {onShowDetails && (
            <QuietButton
              emphasized
              label={t('events.sheet.details')}
              onPress={() => onShowDetails(event.id)}
            />
          )}
          <EventStories eventId={event.id} />
          <EventPosts eventId={event.id} />
        </ScrollView>
      </View>
    </GlassPanel>
  );
}

/** What the summary of an outing says (TG-646): when, who organises it and its event. */
function OutingSheetBody({
  outing,
  onClose,
  onOpenOuting,
  titleRef,
  side = false,
}: Omit<
  BodyProps,
  'event' | 'outing' | 'onShowOutings' | 'onShowMeetingPoints' | 'onShowZones' | 'onShowDetails'
> & {
  outing: Outing;
}) {
  const { t, i18n } = useTranslation();
  const { height } = useWindowDimensions();
  const { colors, spacing, typography } = useTheme();
  const eventTitle = useEventTitle(outing.event_id);
  const me = useCurrentUser();
  // Mine is not a link; while it is not known who I am, it is (as in the lists).
  const isMine = me.data?.id === outing.author.id;

  return (
    <GlassPanel fill={side} solid>
      <View style={[{ gap: spacing.md }, side && styles.fill]}>
        <View style={[styles.header, { gap: spacing.md }]}>
          <View style={[styles.headerText, { gap: spacing.xs }]}>
            <Text
              ref={titleRef}
              accessibilityRole="header"
              style={[typography.title, { color: colors.text.primary }]}
            >
              {outing.title}
            </Text>
            <Text style={[typography.caption, { color: colors.text.secondary }]}>
              {t('events.outings.kind')}
            </Text>
          </View>
          <CloseButton onClose={onClose} />
        </View>

        <ScrollView
          style={side ? styles.fill : { maxHeight: height * MAX_CONTENT_SHARE }}
          contentContainerStyle={{ gap: spacing.md }}
        >
          <View style={{ gap: spacing.xs }}>
            <DateRow
              label={t('events.sheet.start')}
              value={formatEventDateTime(outing.starts_at, i18n.language)}
            />
            <DateRow
              label={t('events.sheet.end')}
              value={formatEventDateTime(outing.ends_at, i18n.language)}
            />
            <DateRow
              label={t('outings.detail.author')}
              value={outing.author.display_name ?? t('outings.detail.unknownAuthor')}
              userId={isMine ? undefined : outing.author.id}
            />
            {outing.event_id ? (
              <DateRow
                label={t('outings.detail.event')}
                value={eventTitle ?? t('events.outings.linkedEvent')}
              />
            ) : null}
          </View>
          {outing.description ? (
            <Text style={[typography.body, { color: colors.text.primary }]}>
              {outing.description}
            </Text>
          ) : null}
          {onOpenOuting && (
            <QuietButton
              emphasized
              label={t('events.outings.open')}
              onPress={() => onOpenOuting(outing.id)}
            />
          )}
        </ScrollView>
      </View>
    </GlassPanel>
  );
}

/** An event or an outing, in the same shell. */
function Body({
  event,
  outing,
  onOpenOuting,
  onShowMeetingPoints,
  onShowZones,
  onShowDetails,
  ...rest
}: BodyProps) {
  if (outing) return <OutingSheetBody outing={outing} onOpenOuting={onOpenOuting} {...rest} />;
  return event ? (
    <SheetBody
      key={event.id}
      event={event}
      onShowMeetingPoints={onShowMeetingPoints}
      onShowZones={onShowZones}
      onShowDetails={onShowDetails}
      {...rest}
    />
  ) : null;
}

/** Phones: a sheet from the bottom, over the screen. */
function BottomSheet({
  event,
  outing,
  onClose,
  onShowOutings,
  onShowMeetingPoints,
  onShowZones,
  onShowDetails,
  onOpenOuting,
}: BodyProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const { spacing } = theme;

  // Enters with a short ease-out; leaves at once (exit faster than enter). Still with reduced motion.
  const shown = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (reduceMotion) return;
    shown.value = withTiming(1, {
      duration: theme.duration.base,
      easing: Easing.out(Easing.cubic),
    });
  }, [reduceMotion, shown, theme.duration.base]);
  const enter = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateY: (1 - shown.value) * ENTER_OFFSET }],
  }));

  return (
    <View style={styles.root}>
      {/* Tapping outside the sheet closes it; the close button is what screen readers get. */}
      <Pressable
        testID="event-sheet-backdrop"
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <Animated.View
        style={[
          styles.sheet,
          {
            maxWidth: readingMaxWidth,
            paddingBottom: insets.bottom + spacing.sm,
            paddingLeft: insets.left + spacing.md,
            paddingRight: insets.right + spacing.md,
          },
          enter,
        ]}
      >
        <Body
          event={event}
          outing={outing}
          onClose={onClose}
          onShowOutings={onShowOutings}
          onShowMeetingPoints={onShowMeetingPoints}
          onShowZones={onShowZones}
          onShowDetails={onShowDetails}
          onOpenOuting={onOpenOuting}
        />
      </Animated.View>
    </View>
  );
}

/**
 * Wide screens: a panel beside the map, which keeps working. It is not modal, so Escape (web)
 * and the back button (Android) are listened to here. When it opens, the focus (and the screen
 * reader) goes to its title, which announces it; on the web, closing it gives the focus back to
 * where it was, usually the marker (WCAG 2.2: 2.4.3 focus order).
 */
function SidePanel({
  event,
  outing,
  onClose,
  onShowOutings,
  onShowMeetingPoints,
  onShowZones,
  onShowDetails,
  onOpenOuting,
  bottomInset,
}: BodyProps & { bottomInset: number }) {
  const { spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  /** Web: where the focus goes back when the panel closes (the last marker chosen). */
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const title = titleRef.current;
    if (Platform.OS !== 'web') {
      if (title) AccessibilityInfo.sendAccessibilityEvent(title, 'focus');
      return;
    }
    // On the web the ref is the DOM node of the heading, which is not focusable by default.
    const heading = title as unknown as HTMLElement | null;
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== heading) returnFocus.current = active;
    if (heading?.focus) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }, [event?.id, outing?.id]);

  // Only on close: choosing another marker keeps the panel open and must not move the focus back.
  useEffect(
    () => () => {
      if (Platform.OS === 'web') returnFocus.current?.focus();
    },
    [],
  );

  useEffect(() => {
    if (Platform.OS === 'web') {
      const onKey = (keyEvent: KeyboardEvent) => {
        // A modal over the panel (a photo, a confirmation) takes its own Escape, on keyup, after
        // this keydown: without this check the whole panel would close under it (TG-68).
        if (keyEvent.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) onClose();
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [onClose]);

  return (
    <View
      testID="event-sheet-side"
      style={{
        width: '50%',
        maxWidth: readingMaxWidth,
        paddingTop: insets.top + spacing.md,
        paddingBottom: insets.bottom + spacing.md + bottomInset,
        paddingRight: insets.right + spacing.md,
      }}
    >
      <Body
        event={event}
        outing={outing}
        onClose={onClose}
        onShowOutings={onShowOutings}
        onShowMeetingPoints={onShowMeetingPoints}
        onShowZones={onShowZones}
        onShowDetails={onShowDetails}
        onOpenOuting={onOpenOuting}
        titleRef={titleRef}
        side
      />
    </View>
  );
}

/**
 * Summary of an event (TG-52, criterion 3): the title, the category, the start and end dates,
 * the summary, where it can be seen and a link to the source (plain https only, opened in the
 * browser), followed by the community posts (TG-628). With an outing it shows the outing instead
 * (TG-646): its dates, its author, its event and a button to its page. On phones, a glass sheet from the bottom;
 * on wide screens, a panel beside the map.
 * It closes with its button, with Escape (web) or the back button (Android), and on phones
 * also by tapping outside it. No sounds.
 */
export function EventSheet({
  event,
  outing = null,
  onClose,
  onShowOutings,
  onShowMeetingPoints,
  onShowZones,
  onShowDetails,
  onOpenOuting,
  side = false,
  bottomInset = 0,
}: Props) {
  const shown = event !== null || outing !== null;
  const body = {
    event,
    outing,
    onClose,
    onShowOutings,
    onShowMeetingPoints,
    onShowZones,
    onShowDetails,
    onOpenOuting,
    bottomInset,
  };
  if (side) return shown ? <SidePanel {...body} /> : null;
  return (
    <Modal
      testID="event-sheet"
      visible={shown}
      transparent
      animationType="none"
      onRequestClose={onClose}
    >
      {shown && <BottomSheet {...body} />}
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  root: { flex: 1, justifyContent: 'flex-end' },
  sheet: { width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center' },
  headerText: { flex: 1 },
  dateRow: { flexDirection: 'row', alignItems: 'baseline' },
  dateValue: { flex: 1 },
  linkValue: { alignItems: 'flex-start' },
  link: { justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { textDecorationLine: 'underline' },
});
