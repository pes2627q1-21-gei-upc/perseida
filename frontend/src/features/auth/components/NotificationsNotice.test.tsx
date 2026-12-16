import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Linking, StyleSheet } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { Text } from 'react-native';
import * as Reanimated from 'react-native-reanimated';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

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

type Status = 'granted' | 'denied' | 'unavailable' | 'pending';

const NOTCH_INSETS = { top: 47, left: 44, right: 44, bottom: 21 };

function InsetsProbe() {
  const insets = useSafeAreaInsets();
  return (
    <Text testID="probe">{`top:${insets.top} left:${insets.left} bottom:${insets.bottom}`}</Text>
  );
}

const tree = (status: Status, insets = SAFE_AREA.insets) => (
  <SafeAreaProvider initialMetrics={{ ...SAFE_AREA, insets }}>
    <NotificationsNotice status={status}>
      <InsetsProbe />
    </NotificationsNotice>
  </SafeAreaProvider>
);

async function renderNotice(status: Status, insets = SAFE_AREA.insets) {
  return render(tree(status, insets));
}

const hasLiveRegion = (node: { props: Record<string, unknown>; parent: unknown }): boolean => {
  let current = node as { props: Record<string, unknown>; parent: unknown } | null;
  while (current) {
    if (current.props?.accessibilityLiveRegion === 'polite') return true;
    current = current.parent as typeof current;
  }
  return false;
};

// The dismissal is persisted in the in-memory SecureStore: every test starts without it.
beforeEach(async () => {
  await SecureStore.deleteItemAsync('perseida.notificationsNoticeDismissed');
});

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
    'explains the %s state and announces only the message to screen readers',
    async (status, key) => {
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();

      await renderNotice(status);

      expect(screen.getByText(i18n.t(key))).toBeOnTheScreen();
      expect(announce).toHaveBeenCalledTimes(1);
      expect(announce).toHaveBeenCalledWith(i18n.t(key));
    },
  );

  it('announces the message once when it appears, never the buttons', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
    const view = await renderNotice('pending');
    expect(announce).not.toHaveBeenCalled();

    await view.rerender(tree('denied'));
    await view.rerender(tree('denied'));

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(i18n.t('notifications.denied'));
    for (const button of screen.getAllByRole('button')) {
      expect(hasLiveRegion(button as never)).toBe(false);
    }
  });

  it('does not announce anything when the strip stays hidden', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
    await SecureStore.setItemAsync('perseida.notificationsNoticeDismissed', '1');

    await renderNotice('denied');

    expect(announce).not.toHaveBeenCalled();
  });

  it('reads message, then "Open settings", then "Close"', async () => {
    await renderNotice('denied');

    const names = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel);
    expect(names).toEqual([i18n.t('notifications.openSettings'), i18n.t('notifications.dismiss')]);
  });

  it('offers only "Close" when the settings cannot help', async () => {
    await renderNotice('unavailable');

    expect(screen.queryByRole('button', { name: i18n.t('notifications.openSettings') })).toBeNull();
    expect(screen.getByRole('button', { name: i18n.t('notifications.dismiss') })).toBeOnTheScreen();
  });

  it('gives its children a zero top inset while the strip is visible, and the real one otherwise', async () => {
    const view = await renderNotice('denied', NOTCH_INSETS);
    await act(async () => {});
    expect(screen.getByTestId('probe')).toHaveTextContent('top:0 left:44 bottom:21');

    await view.rerender(tree('granted', NOTCH_INSETS));
    expect(screen.getByTestId('probe')).toHaveTextContent('top:47 left:44 bottom:21');
  });

  it('gives its children the real top inset until the stored choice is known', async () => {
    jest.mocked(SecureStore.getItemAsync).mockReturnValueOnce(new Promise(() => undefined));
    await renderNotice('denied', NOTCH_INSETS);

    expect(screen.getByTestId('probe')).toHaveTextContent('top:47 left:44 bottom:21');
    expect(screen.queryByText(i18n.t('notifications.denied'))).toBeNull();
  });

  it('keeps the strip below the notch and clear of the sides in landscape', async () => {
    await renderNotice('denied', NOTCH_INSETS);
    await act(async () => {});

    const style = StyleSheet.flatten(screen.getByTestId('notifications-notice').props.style);
    expect(style.paddingTop).toBeGreaterThanOrEqual(NOTCH_INSETS.top);
    expect(style.paddingLeft).toBeGreaterThanOrEqual(NOTCH_INSETS.left);
    expect(style.paddingRight).toBeGreaterThanOrEqual(NOTCH_INSETS.right);
  });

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

  it('leaves at once, with no fade, when the person asked for reduced motion', async () => {
    jest.spyOn(Reanimated, 'useReducedMotion').mockReturnValue(true);
    await renderNotice('denied');
    await act(async () => {});

    await fireEvent.press(screen.getByRole('button', { name: i18n.t('notifications.dismiss') }));

    expect(screen.queryByText(i18n.t('notifications.denied'))).toBeNull();
  });

  it('closes when dismissed and does not come back on the next launch', async () => {
    const first = await renderNotice('denied');

    await fireEvent.press(screen.getByRole('button', { name: i18n.t('notifications.dismiss') }));

    // It fades out first (120 ms), then it is gone.
    await waitFor(() => expect(screen.queryByText(i18n.t('notifications.denied'))).toBeNull());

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
