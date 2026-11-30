import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { AppState, type AppStateStatus } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse } from '../../../../__mocks__/apod';
import { launchEvent, meteorShowerEvent } from '../../../../__mocks__/events';
import i18n from '../../../shared/i18n';
import { saveTokens } from '../../auth/tokenStorage';
import { ZonesScreen } from './ZonesScreen';

const mockRouter = {
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
  push: jest.fn(),
  replace: jest.fn(),
};
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({}),
}));

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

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
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

/** Where the person is: synthetic coordinates in Barcelona. */
const DEVICE = { latitude: 41.4036, longitude: 2.1744 };

const t = (key: string) => i18n.t(key);

let client: QueryClient;

function urlOf(input: RequestInfo | URL): URL {
  if (typeof input === 'string') return new URL(input);
  return input instanceof URL ? input : new URL(input.url);
}

function grant() {
  permission.mockResolvedValue({ status: 'granted' } as Location.LocationPermissionResponse);
  position.mockResolvedValue({
    coords: DEVICE,
    timestamp: 0,
  } as Location.LocationObject);
}

async function renderScreen(eventId = launchEvent.id) {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>
        <ZonesScreen eventId={eventId} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  grant();
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const { pathname } = urlOf(input as RequestInfo);
    // The events of the map, where the title of the event is looked up.
    if (pathname === '/api/events/active') return jsonResponse([meteorShowerEvent]);
    if (pathname === '/api/events/upcoming') return jsonResponse([launchEvent]);
    throw new Error(`unexpected request to ${pathname}`);
  });
});

afterEach(() => {
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('ZonesScreen (TG-72)', () => {
  it('is headed by the title of the zones', async () => {
    await renderScreen();

    const title = t('zones.title');
    expect(title).not.toBe('zones.title');
    expect(await screen.findByRole('header', { name: title })).toBeTruthy();
  });

  it('names the event the zones are for', async () => {
    await renderScreen();

    expect(await screen.findByText(launchEvent.title)).toBeTruthy();
  });

  it('asks for the location of the person once, when it opens', async () => {
    await renderScreen();

    await waitFor(() => expect(position).toHaveBeenCalledTimes(1));
    expect(permission).toHaveBeenCalledTimes(1);
  });

  it('once granted shows neither the spinner nor the messages of the location', async () => {
    await renderScreen();
    await waitFor(() => expect(position).toHaveBeenCalledTimes(1));
    await screen.findByText(launchEvent.title);

    expect(screen.queryByLabelText(t('zones.location.locating'))).toBeNull();
    expect(screen.queryByText(t('zones.location.denied'))).toBeNull();
    expect(screen.queryByText(t('zones.location.unavailable'))).toBeNull();
    expect(screen.queryByRole('button', { name: t('zones.location.retry') })).toBeNull();
  });

  it('shows a labelled spinner while the position comes', async () => {
    position.mockReturnValue(new Promise(() => undefined));
    await renderScreen();
    await waitFor(() => expect(permission).toHaveBeenCalledTimes(1));

    const label = t('zones.location.locating');
    expect(label).not.toBe('zones.location.locating');
    expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.queryByText(t('zones.location.denied'))).toBeNull();
    expect(screen.queryByText(t('zones.location.unavailable'))).toBeNull();
  });

  describe('without the location of the person', () => {
    it('says so, with no button, when the permission is denied: it is given in the settings', async () => {
      permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
      await renderScreen();

      const message = t('zones.location.denied');
      expect(message).not.toBe('zones.location.denied');
      expect(await screen.findByText(message)).toBeTruthy();
      expect(position).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: t('zones.location.retry') })).toBeNull();
      expect(screen.queryByLabelText(t('zones.location.locating'))).toBeNull();
      expect(screen.queryByText(t('zones.location.unavailable'))).toBeNull();
    });

    it('says so, with a retry button, when the device cannot find the position', async () => {
      position.mockRejectedValueOnce(new Error('Location services are disabled'));
      await renderScreen();

      const message = t('zones.location.unavailable');
      expect(message).not.toBe('zones.location.unavailable');
      expect(message).not.toBe(t('zones.location.denied'));
      expect(await screen.findByText(message)).toBeTruthy();
      expect(screen.getByRole('button', { name: t('zones.location.retry') })).toBeTruthy();
      expect(screen.queryByText(t('zones.location.denied'))).toBeNull();
    });

    it('asks for the position again with the retry button', async () => {
      position.mockRejectedValueOnce(new Error('Location services are disabled'));
      await renderScreen();
      await screen.findByText(t('zones.location.unavailable'));

      await fireEvent.press(screen.getByRole('button', { name: t('zones.location.retry') }));

      await waitFor(() => expect(position).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(screen.queryByText(t('zones.location.unavailable'))).toBeNull());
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

    it('asks for the position again by itself', async () => {
      permission.mockResolvedValueOnce({
        status: 'denied',
      } as Location.LocationPermissionResponse);
      await renderScreen();
      await screen.findByText(t('zones.location.denied'));
      expect(position).not.toHaveBeenCalled();

      currentPermission.mockResolvedValue({
        status: 'granted',
      } as Location.LocationPermissionResponse);
      await act(async () => {
        for (const listener of appStateListeners) listener('active');
      });

      await waitFor(() => expect(position).toHaveBeenCalledTimes(1));
      expect(permission).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(screen.queryByText(t('zones.location.denied'))).toBeNull());
    });
  });
});

describe('ZonesScreen back button (TG-72)', () => {
  it('goes back to where the person came from', async () => {
    mockRouter.canGoBack.mockReturnValue(true);
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: t('common.back') }));

    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('goes home when it was opened from a link, with nowhere to go back to', async () => {
    mockRouter.canGoBack.mockReturnValue(false);
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: t('common.back') }));

    expect(mockRouter.replace).toHaveBeenCalledWith('/');
    expect(mockRouter.back).not.toHaveBeenCalled();
  });
});
