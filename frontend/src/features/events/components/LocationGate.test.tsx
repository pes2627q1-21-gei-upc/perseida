import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { BottomTabBarHeightContext } from 'expo-router/tabs';
import { AppState, type AppStateStatus, StyleSheet, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { buildTheme, readingMaxWidth } from '../../../shared/theme';
import type { Position } from '../../../shared/location/position';
import { LocationGate } from './LocationGate';

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  getForegroundPermissionsAsync: jest.fn(),
}));

const permission = jest.mocked(Location.requestForegroundPermissionsAsync);
const position = jest.mocked(Location.getCurrentPositionAsync);
const currentPermission = jest.mocked(Location.getForegroundPermissionsAsync);

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 12, right: 8, bottom: 0 },
};

/** Where the person is: synthetic coordinates in Barcelona. */
const DEVICE: Position = { latitude: 41.4036, longitude: 2.1744 };

// Distinct from any key on purpose: the gate must show the texts it is given.
const TEXTS = {
  denied: 'Allow the location in the settings',
  unavailable: 'We cannot find where you are',
  locating: 'Finding where you are',
  useLocation: 'Use my location',
  retry: 'Try again',
};

const BAR_BOTTOM = 56;
const TAB_BAR = 83;
const AT_DEVICE = 'at 41.4036,2.1744';

const children = jest.fn((p: Position) => <Text>{`at ${p.latitude},${p.longitude}`}</Text>);

function grant() {
  permission.mockResolvedValue({ status: 'granted' } as Location.LocationPermissionResponse);
  position.mockResolvedValue({ coords: DEVICE, timestamp: 0 } as Location.LocationObject);
}

async function renderGate({
  eventTitle,
  tabBarHeight,
}: { eventTitle?: string; tabBarHeight?: number } = {}) {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <BottomTabBarHeightContext.Provider value={tabBarHeight}>
        <LocationGate texts={TEXTS} eventTitle={eventTitle} barBottom={BAR_BOTTOM}>
          {children}
        </LocationGate>
      </BottomTabBarHeightContext.Provider>
    </SafeAreaProvider>,
  );
}

function scrollStyle() {
  // The only scroll of these branches is the one with this prop.
  const [scroll] = screen.root!.queryAll((node) => node.props.contentContainerStyle != null);
  return StyleSheet.flatten(scroll.props.contentContainerStyle);
}

beforeEach(() => {
  grant();
});

afterEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('LocationGate (TG-72)', () => {
  it('waits for the explicit “Use my location” action before asking', async () => {
    await renderGate();

    expect(permission).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: TEXTS.useLocation }));

    await waitFor(() => expect(position).toHaveBeenCalledTimes(1));
    expect(permission).toHaveBeenCalledTimes(1);
  });

  describe('with the position', () => {
    it('hands it to the children and shows nothing else', async () => {
      await renderGate({ eventTitle: 'Perseids' });
      await fireEvent.press(screen.getByRole('button', { name: TEXTS.useLocation }));

      expect(await screen.findByText(AT_DEVICE)).toBeTruthy();
      expect(children).toHaveBeenLastCalledWith(DEVICE);
      expect(screen.queryByLabelText(TEXTS.locating)).toBeNull();
      expect(screen.queryByText(TEXTS.denied)).toBeNull();
      expect(screen.queryByText(TEXTS.unavailable)).toBeNull();
      expect(screen.queryByRole('button', { name: TEXTS.retry })).toBeNull();
      // The children own the whole screen: no title, no scroll around them.
      expect(screen.queryByText('Perseids')).toBeNull();
    });
  });

  describe('without the position', () => {
    it('shows a labelled spinner after the person asks to use their location', async () => {
      position.mockReturnValue(new Promise(() => undefined));
      await renderGate();
      await fireEvent.press(screen.getByRole('button', { name: TEXTS.useLocation }));
      await waitFor(() => expect(permission).toHaveBeenCalledTimes(1));

      expect(screen.getByLabelText(TEXTS.locating)).toBeTruthy();
      expect(screen.queryByText(TEXTS.denied)).toBeNull();
      expect(screen.queryByText(TEXTS.unavailable)).toBeNull();
      expect(children).not.toHaveBeenCalled();
    });

    it('says so, with no button, when the permission is denied', async () => {
      permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
      await renderGate();
      await fireEvent.press(screen.getByRole('button', { name: TEXTS.useLocation }));

      expect(await screen.findByText(TEXTS.denied)).toBeTruthy();
      expect(position).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: TEXTS.retry })).toBeNull();
      expect(screen.queryByLabelText(TEXTS.locating)).toBeNull();
      expect(screen.queryByText(TEXTS.unavailable)).toBeNull();
      expect(children).not.toHaveBeenCalled();
    });

    it('says so, with a retry button, when the device cannot find the position', async () => {
      position.mockRejectedValueOnce(new Error('Location services are disabled'));
      await renderGate();
      await fireEvent.press(screen.getByRole('button', { name: TEXTS.useLocation }));

      expect(await screen.findByText(TEXTS.unavailable)).toBeTruthy();
      expect(screen.getByRole('button', { name: TEXTS.retry })).toBeTruthy();
      expect(screen.queryByText(TEXTS.denied)).toBeNull();
      expect(screen.queryByLabelText(TEXTS.locating)).toBeNull();
    });

    it('asks for the position again with the retry button', async () => {
      position.mockRejectedValueOnce(new Error('Location services are disabled'));
      await renderGate();
      await fireEvent.press(screen.getByRole('button', { name: TEXTS.useLocation }));
      await screen.findByText(TEXTS.unavailable);

      await fireEvent.press(screen.getByRole('button', { name: TEXTS.retry }));

      await waitFor(() => expect(position).toHaveBeenCalledTimes(2));
      expect(await screen.findByText(AT_DEVICE)).toBeTruthy();
      expect(screen.queryByText(TEXTS.unavailable)).toBeNull();
    });

    it('names the event above the message when it has a title', async () => {
      permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
      await renderGate({ eventTitle: 'Perseids' });
      await fireEvent.press(screen.getByRole('button', { name: TEXTS.useLocation }));

      expect(await screen.findByText('Perseids')).toBeTruthy();
      expect(screen.getByText(TEXTS.denied)).toBeTruthy();
    });

    it('names no event when it has no title', async () => {
      permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
      await renderGate();
      await fireEvent.press(screen.getByRole('button', { name: TEXTS.useLocation }));

      await screen.findByText(TEXTS.denied);
      expect(screen.queryByText('Perseids')).toBeNull();
    });

    it('lays out the reading column under the bar, clear of the sides', async () => {
      permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
      await renderGate({ tabBarHeight: TAB_BAR });
      await fireEvent.press(screen.getByRole('button', { name: TEXTS.useLocation }));
      await screen.findByText(TEXTS.denied);

      const { spacing } = buildTheme('dia');
      const style = scrollStyle();
      expect(style.maxWidth).toBe(readingMaxWidth);
      expect(style.paddingTop).toBe(BAR_BOTTOM + spacing.md);
      expect(style.paddingLeft).toBe(SAFE_AREA.insets.left + spacing.md);
      expect(style.paddingRight).toBe(SAFE_AREA.insets.right + spacing.md);
    });

    describe('keeps every branch clear of the floating tab bar', () => {
      const expected = TAB_BAR + buildTheme('dia').spacing.md;

      it('when the permission is denied', async () => {
        permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
        await renderGate({ tabBarHeight: TAB_BAR });
        await fireEvent.press(screen.getByRole('button', { name: TEXTS.useLocation }));
        await screen.findByText(TEXTS.denied);

        expect(scrollStyle().paddingBottom).toBe(expected);
      });

      it('when the position is not available', async () => {
        position.mockRejectedValueOnce(new Error('Location services are disabled'));
        await renderGate({ tabBarHeight: TAB_BAR });
        await fireEvent.press(screen.getByRole('button', { name: TEXTS.useLocation }));
        await screen.findByText(TEXTS.unavailable);

        expect(scrollStyle().paddingBottom).toBe(expected);
      });

      it('while the position is being located', async () => {
        position.mockReturnValue(new Promise(() => undefined));
        await renderGate({ tabBarHeight: TAB_BAR });
        await fireEvent.press(screen.getByRole('button', { name: TEXTS.useLocation }));
        await screen.findByLabelText(TEXTS.locating);

        expect(scrollStyle().paddingBottom).toBe(expected);
      });
    });
  });

  describe('back to the app with the permission given in the settings', () => {
    let appStateListeners: ((state: AppStateStatus) => void)[] = [];

    beforeEach(() => {
      appStateListeners = [];
      jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
        if (type === 'change') appStateListeners.push(listener as (state: AppStateStatus) => void);
        return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
      });
    });

    it('waits for another explicit action after permission changes in settings', async () => {
      permission.mockResolvedValueOnce({
        status: 'denied',
      } as Location.LocationPermissionResponse);
      await renderGate();
      await fireEvent.press(screen.getByRole('button', { name: TEXTS.useLocation }));
      await screen.findByText(TEXTS.denied);
      expect(position).not.toHaveBeenCalled();

      currentPermission.mockResolvedValue({
        status: 'granted',
      } as Location.LocationPermissionResponse);
      await act(async () => {
        for (const listener of appStateListeners) listener('active');
      });

      await waitFor(() =>
        expect(screen.getByRole('button', { name: TEXTS.useLocation })).toBeTruthy(),
      );
      expect(position).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByRole('button', { name: TEXTS.useLocation }));
      await waitFor(() => expect(position).toHaveBeenCalledTimes(1));
      expect(permission).toHaveBeenCalledTimes(2);
      expect(await screen.findByText(AT_DEVICE)).toBeTruthy();
      expect(screen.queryByText(TEXTS.denied)).toBeNull();
    });
  });
});
