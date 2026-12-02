import { Star } from 'phosphor-react-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { focusRingShadow, useTheme } from '../../../shared/theme';
import type { ClassifiedEvent } from '../classifyEvents';
import { describeEvent, formatEventWhen, formatEventWhere } from '../formatEvent';
import { EventOrb } from './EventOrb';

interface Props {
  event: ClassifiedEvent;
  /** Distance from the device, when «Near me» is on (TG-51). */
  distanceKm?: number;
  /** Makes the row a button that opens the summary of the event. */
  onPress?: () => void;
  /** Whether the user follows the event (TG-53). */
  subscribed?: boolean;
  /** Shows the star that follows or stops following the event; without it, no star. */
  onToggleSubscription?: () => void;
  /** Already translated message of a failed subscription, shown in the row. */
  subscriptionError?: string;
  /** The star cannot be pressed: whether the event is followed is not known yet. */
  subscriptionDisabled?: boolean;
}

/**
 * One event: its orb, title, dates, where it can be seen and whether it is happening now.
 * Read as a single item that says all of it. It has no material of its own: it goes on glass.
 */
export function EventRow({
  event,
  distanceKm,
  onPress,
  subscribed = false,
  onToggleSubscription,
  subscriptionError,
  subscriptionDisabled = false,
}: Props) {
  const { t, i18n } = useTranslation();
  const { colors, iconSizes, radii, spacing, touch, typography } = useTheme();
  const when = formatEventWhen(event, i18n.language);
  const where = formatEventWhere(event.location, t, i18n.language);
  const active = event.status === 'active';
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    // Android and the web read the polite live region by themselves; iOS needs an announcement.
    if (subscriptionError && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(subscriptionError);
    }
  }, [subscriptionError]);
  const distance =
    distanceKm === undefined
      ? undefined
      : t('events.search.distance', {
          distance: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 0 }).format(
            distanceKm,
          ),
        });

  const label = [describeEvent(event, t), when, where, distance].filter(Boolean).join(', ');
  const content = (
    <>
      <EventOrb category={event.category} active={active} />
      <View style={[styles.text, { gap: spacing.xs }]}>
        <Text style={[typography.bodyStrong, { color: colors.text.primary }]}>{event.title}</Text>
        <Text style={[typography.caption, { color: colors.text.secondary }]}>{when}</Text>
        <Text style={[typography.caption, { color: colors.text.secondary }]}>{where}</Text>
        {distance && (
          <Text style={[typography.caption, { color: colors.text.secondary }]}>{distance}</Text>
        )}
        {active && (
          <Text style={[typography.caption, { color: colors.text.primary }]}>
            {t('events.status.active')}
          </Text>
        )}
      </View>
    </>
  );

  // With `onPress`, the details are the button that opens the summary; otherwise one item for
  // screen readers. The star is a sibling, never inside it: pressing it opens nothing (TG-671).
  const besideStar = onToggleSubscription !== undefined;
  const details = onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={t('events.sheet.openHint')}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.row,
        besideStar && styles.text,
        {
          gap: spacing.md,
          minHeight: touch.min,
          borderRadius: radii.md,
          opacity: pressed ? 0.7 : 1,
          // Keyboard focus (WCAG 2.4.7).
          boxShadow: focused ? focusRingShadow(colors.focusRing) : undefined,
        },
      ]}
    >
      {content}
    </Pressable>
  ) : (
    <View
      accessible
      accessibilityLabel={label}
      style={[styles.row, besideStar && styles.text, { gap: spacing.md }]}
    >
      {content}
    </View>
  );

  if (!onToggleSubscription) return details;
  return (
    <View style={{ gap: spacing.xs }}>
      <View style={[styles.row, { gap: spacing.sm }]}>
        {details}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('events.subscription.follow', { title: event.title })}
          accessibilityState={{ selected: subscribed, disabled: subscriptionDisabled }}
          disabled={subscriptionDisabled}
          onPress={onToggleSubscription}
          style={({ pressed }) => ({
            minWidth: touch.min,
            minHeight: touch.min,
            borderRadius: radii.pill,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed ? colors.surface.onGlass : 'transparent',
            opacity: subscriptionDisabled ? 0.5 : 1,
          })}
        >
          {/* Outlined or filled: the shape tells the state, not only the colour. */}
          <Star size={iconSizes.md} color={colors.brand} weight={subscribed ? 'fill' : 'regular'} />
        </Pressable>
      </View>
      {subscriptionError ? (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          aria-live="polite"
          style={[typography.caption, { color: colors.state.danger }]}
        >
          {subscriptionError}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  text: { flex: 1 },
});
