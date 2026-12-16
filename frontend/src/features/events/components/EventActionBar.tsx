import { CalendarBlank, Chats, FileText, UsersThree } from 'phosphor-react-native';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { errorMessage } from '../../../shared/errors';
import { focusRingShadow, useTheme } from '../../../shared/theme';
import { QuietButton } from '../../../shared/ui';
import { useAddToCalendar } from '../hooks/useAddToCalendar';
import { TelescopeIcon } from './TelescopeIcon';

type Props = {
  eventId: string;
  onShowChat?: (eventId: string) => void;
  onShowZones?: (eventId: string) => void;
  onShowOutings?: (eventId: string) => void;
  onShowDetails?: (eventId: string) => void;
};

type ActionProps = {
  label: string;
  busy?: boolean;
  onPress: () => void;
  icon: (size: number, color: string) => ReactNode;
};

function Action({ label, busy, onPress, icon }: ActionProps) {
  const { colors, iconSizes, radii, spacing, touch, typography } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={busy ? { busy: true, disabled: true } : undefined}
      disabled={busy}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{ flexGrow: 1, minWidth: touch.min + spacing.md, minHeight: touch.min }}
    >
      {({ pressed }) => (
        <View
          pointerEvents="none"
          style={{
            flex: 1,
            minHeight: touch.min,
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.xs,
            borderRadius: radii.md,
            backgroundColor: pressed ? colors.surface.onGlass : 'transparent',
            boxShadow: focused ? focusRingShadow(colors.focusRing) : undefined,
          }}
        >
          {icon(iconSizes.md, colors.text.primary)}
          <Text style={[typography.caption, { color: colors.text.primary, textAlign: 'center' }]}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

/**
 * Calendar action (TG-76 logic): while the file is prepared it says so and ignores taps; a failure
 * is told in a live region below the bar with a retry when it can be retried.
 */
function useCalendarAction(eventId: string) {
  const { t } = useTranslation();
  const { mutate, isPending, error } = useAddToCalendar();
  // Kept apart from `error`, which is cleared when a retry starts: the retry button that has the
  // focus must not unmount while it runs (WCAG 2.4.3).
  const [canRetry, setCanRetry] = useState(false);
  const message = error ? errorMessage(t, error.code, error.retryable) : undefined;
  useAnnounceOnIos(message);
  const run = () =>
    mutate(eventId, {
      onSuccess: () => setCanRetry(false),
      onError: (failure) => setCanRetry(failure.retryable),
    });
  return { isPending, message, canRetry, run };
}

export function EventActionBar({
  eventId,
  onShowChat,
  onShowZones,
  onShowOutings,
  onShowDetails,
}: Props) {
  const { t } = useTranslation();
  const { colors, radii, spacing, typography } = useTheme();
  const calendar = useCalendarAction(eventId);
  return (
    <View style={{ gap: spacing.sm }}>
      <View
        testID="event-action-bar"
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: spacing.xs,
          padding: spacing.sm,
          borderRadius: radii.lg,
          // Solid, like the actions of an outing: the text keeps its contrast on every theme.
          backgroundColor: colors.surface.glassSolid,
        }}
      >
        {onShowChat && (
          <Action
            label={t('events.sheet.actionChat')}
            onPress={() => onShowChat(eventId)}
            icon={(size, color) => <Chats size={size} color={color} />}
          />
        )}
        <Action
          label={
            calendar.isPending ? t('events.calendar.preparing') : t('events.sheet.actionCalendar')
          }
          busy={calendar.isPending}
          onPress={calendar.run}
          icon={(size, color) => <CalendarBlank size={size} color={color} />}
        />
        {onShowZones && (
          <Action
            label={t('events.sheet.actionZones')}
            onPress={() => onShowZones(eventId)}
            icon={(size, color) => <TelescopeIcon size={size} color={color} />}
          />
        )}
        {onShowOutings && (
          <Action
            label={t('events.sheet.actionOutings')}
            onPress={() => onShowOutings(eventId)}
            icon={(size, color) => <UsersThree size={size} color={color} />}
          />
        )}
        {onShowDetails && (
          <Action
            label={t('events.sheet.actionDetails')}
            onPress={() => onShowDetails(eventId)}
            icon={(size, color) => <FileText size={size} color={color} />}
          />
        )}
      </View>
      {calendar.message !== undefined && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={[typography.body, { color: colors.text.primary }]}
        >
          {calendar.message}
        </Text>
      )}
      {calendar.canRetry && (
        <QuietButton
          emphasized
          label={t('events.calendar.retry')}
          busy={calendar.isPending}
          onPress={calendar.run}
        />
      )}
    </View>
  );
}
