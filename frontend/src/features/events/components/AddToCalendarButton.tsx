import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { errorMessage } from '../../../shared/errors';
import { useTheme } from '../../../shared/theme';
import { QuietButton } from '../../../shared/ui';
import { useAddToCalendar } from '../hooks/useAddToCalendar';

/**
 * «Add to calendar» (TG-76): while the file is prepared the button says so and ignores taps; a
 * failure is told in a live region with a retry (when it can be retried) and never blocks the sheet.
 */
export function AddToCalendarButton({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const { typography, colors } = useTheme();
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

  return (
    <>
      <QuietButton
        emphasized
        label={isPending ? t('events.calendar.preparing') : t('events.calendar.add')}
        busy={isPending}
        onPress={run}
      />
      {message !== undefined && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={[typography.body, { color: colors.text.primary }]}
        >
          {message}
        </Text>
      )}
      {canRetry && (
        <QuietButton emphasized label={t('events.calendar.retry')} busy={isPending} onPress={run} />
      )}
    </>
  );
}
