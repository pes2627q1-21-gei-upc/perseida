import { useTranslation } from 'react-i18next';

import { StatusPanel } from '../../../shared/ui';

/** `onRetry` is only given for retryable errors (gestio-errors): the rest show just the message. */
type Props = { state: 'loading' } | { state: 'error'; code: string; onRetry?: () => void };

/** Loading and error states of the notification preferences, on the shared StatusPanel. */
export function NotificationPreferencesStatus(props: Props) {
  const { t } = useTranslation();
  const texts = {
    loadingLabel: t('notifications.loadingLabel'),
    retry: t('notifications.retry'),
    retryHint: t('notifications.retryHint'),
  };
  return <StatusPanel texts={texts} {...props} />;
}
