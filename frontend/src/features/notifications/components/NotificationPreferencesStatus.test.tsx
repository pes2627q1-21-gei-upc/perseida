import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import i18n from '../../../shared/i18n';
import { NotificationPreferencesStatus } from './NotificationPreferencesStatus';

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function renderStatus(ui: React.JSX.Element) {
  return render(<SafeAreaProvider initialMetrics={SAFE_AREA}>{ui}</SafeAreaProvider>);
}

describe('NotificationPreferencesStatus (TG-74)', () => {
  it('shows the translated loading label', async () => {
    await renderStatus(<NotificationPreferencesStatus state="loading" />);

    expect(screen.getByLabelText(i18n.t('notifications.loadingLabel'))).toBeOnTheScreen();
  });

  it('shows the message of the error code and a retry button when it can be retried', async () => {
    const onRetry = jest.fn();
    await renderStatus(
      <NotificationPreferencesStatus state="error" code="NETWORK_ERROR" onRetry={onRetry} />,
    );

    expect(screen.getByRole('alert')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('notifications.retry') }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('gives the retry button its translated hint', async () => {
    await renderStatus(
      <NotificationPreferencesStatus state="error" code="NETWORK_ERROR" onRetry={jest.fn()} />,
    );

    expect(screen.getByRole('button', { name: i18n.t('notifications.retry') })).toHaveProp(
      'accessibilityHint',
      i18n.t('notifications.retryHint'),
    );
  });

  it('shows no retry button without onRetry', async () => {
    await renderStatus(<NotificationPreferencesStatus state="error" code="SESSION_EXPIRED" />);

    expect(screen.queryByRole('button')).toBeNull();
  });
});
