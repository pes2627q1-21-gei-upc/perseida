import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Linking, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ca from '../../../../locales/ca.json';
import en from '../../../../locales/en.json';
import es from '../../../../locales/es.json';
import i18n from '../../../shared/i18n';
import { NotificationsNotice } from './NotificationsNotice';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

async function renderNotice(status: 'granted' | 'denied' | 'unavailable' | 'pending') {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <NotificationsNotice status={status} />
    </SafeAreaProvider>,
  );
}

const hasLiveRegion = (node: { props: Record<string, unknown>; parent: unknown }): boolean => {
  let current = node as { props: Record<string, unknown>; parent: unknown } | null;
  while (current) {
    if (current.props?.accessibilityLiveRegion === 'polite') return true;
    current = current.parent as typeof current;
  }
  return false;
};

// The dismissal is persisted in the in-memory SecureStore: it is the last stateful test of the file.
afterEach(() => {
  jest.restoreAllMocks();
});

describe('NotificationsNotice (TG-73 criteria 14 and 15)', () => {
  it.each(['granted', 'pending'] as const)(
    'shows nothing when the status is %s',
    async (status) => {
      await renderNotice(status);

      expect(screen.queryByText(i18n.t('notifications.denied'))).toBeNull();
      expect(screen.queryByText(i18n.t('notifications.unavailable'))).toBeNull();
      expect(screen.queryByRole('button')).toBeNull();
    },
  );

  it.each([
    ['denied', 'notifications.denied'],
    ['unavailable', 'notifications.unavailable'],
  ] as const)(
    'explains the %s state, announced politely to screen readers',
    async (status, key) => {
      await renderNotice(status);

      const text = screen.getByText(i18n.t(key));
      expect(text).toBeOnTheScreen();
      expect(hasLiveRegion(text as never)).toBe(true);
    },
  );

  it('opens the system settings from a named button', async () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await renderNotice('denied');

    await fireEvent.press(
      screen.getByRole('button', { name: i18n.t('notifications.openSettings') }),
    );

    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('both buttons are at least 48 dp tall', async () => {
    await renderNotice('denied');

    for (const key of ['notifications.openSettings', 'notifications.dismiss']) {
      const style = StyleSheet.flatten(
        screen.getByRole('button', { name: i18n.t(key) }).props.style,
      );
      expect(Math.max(style?.minHeight ?? 0, style?.height ?? 0)).toBeGreaterThanOrEqual(48);
    }
  });

  it('closes when dismissed and does not come back on the next launch', async () => {
    const first = await renderNotice('denied');

    await fireEvent.press(screen.getByRole('button', { name: i18n.t('notifications.dismiss') }));

    await act(async () => {});
    expect(screen.queryByText(i18n.t('notifications.denied'))).toBeNull();

    first.unmount();
    await renderNotice('denied');
    await act(async () => {});
    expect(screen.queryByText(i18n.t('notifications.denied'))).toBeNull();
  });

  it('is readable in Catalan, Spanish and English', async () => {
    for (const lang of [ca, es, en]) {
      const notifications = (lang as unknown as Record<string, Record<string, string>>)
        .notifications;
      for (const key of ['denied', 'unavailable', 'openSettings', 'dismiss']) {
        expect(typeof notifications[key]).toBe('string');
        expect(notifications[key].length).toBeGreaterThan(0);
      }
    }
  });
});
