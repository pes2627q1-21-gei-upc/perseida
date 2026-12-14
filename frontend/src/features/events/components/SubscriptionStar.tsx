import { Star } from 'phosphor-react-native';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Platform, Pressable, Text, View } from 'react-native';

import { useTheme } from '../../../shared/theme';

interface StarProps {
  /** Title of the event, for the name of the button. */
  title: string;
  /** Whether the user follows the event. */
  subscribed: boolean;
  /** Whether the event is followed is not known yet: the star cannot be pressed. */
  disabled: boolean;
  onPress: () => void;
}

/**
 * The star that follows or stops following an event (TG-53), the same in the list and in the
 * summary of the event (issue #666). Outlined or filled: the shape tells the state, not only
 * the colour.
 */
export function SubscriptionStar({ title, subscribed, disabled, onPress }: StarProps) {
  const { t } = useTranslation();
  const { colors, iconSizes, radii, touch } = useTheme();
  return (
    <Pressable
      testID="event-subscription"
      accessibilityRole="button"
      accessibilityLabel={t('events.subscription.follow', { title })}
      accessibilityState={{ selected: subscribed, disabled }}
      // react-native-web does not read accessibilityState: on the web it is a toggle button.
      aria-pressed={subscribed}
      disabled={disabled}
      onPress={onPress}
      style={{
        minWidth: touch.min,
        minHeight: touch.min,
        borderRadius: radii.pill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'transparent',
      }}
    >
      {({ pressed }) => (
        <View
          pointerEvents="none"
          style={{
            minWidth: touch.min,
            minHeight: touch.min,
            borderRadius: radii.pill,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed ? colors.surface.onGlass : 'transparent',
            opacity: disabled ? 0.5 : 1,
          }}
        >
          <Star size={iconSizes.md} color={colors.brand} weight={subscribed ? 'fill' : 'regular'} />
        </View>
      )}
    </Pressable>
  );
}

/** Already translated message of a failed subscription, read out when it appears. */
export function SubscriptionError({ message }: { message?: string }) {
  const { colors, typography } = useTheme();

  useEffect(() => {
    // Android and the web read the polite live region by themselves; iOS needs an announcement.
    if (message && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  if (!message) return null;
  return (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      aria-live="polite"
      style={[typography.caption, { color: colors.state.danger }]}
    >
      {message}
    </Text>
  );
}
