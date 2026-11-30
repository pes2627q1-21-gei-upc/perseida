import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { BottomTabBarHeightContext } from 'expo-router/tabs';
import { AppState, type AppStateStatus, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { launchEvent, meteorShowerEvent } from '../../../../__mocks__/events';
import { cityPark, darkValley, hillTop } from '../../../../__mocks__/zones';
import { errorMessage } from '../../../shared/errors';
import i18n from '../../../shared/i18n';
import { buildTheme } from '../../../shared/theme';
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

/** In the order of the API: not the one by name nor the one by distance. */
const received = [hillTop, cityPark, darkValley];

let client: QueryClient;
let fetchSpy: jest.SpyInstance;
let recommended: () => Response | Promise<Response>;

function urlOf(input: RequestInfo | URL): URL {
  if (typeof input === 'string') return new URL(input);
  return input instanceof URL ? input : new URL(input.url);
}

/** The query strings of the requests for zones, in order. */
function zoneRequests(): URLSearchParams[] {
  return fetchSpy.mock.calls
    .map(([input]) => urlOf(input as RequestInfo))
    .filter((url) => url.pathname === '/api/observation-zones/recommended')
    .map((url) => url.searchParams);
}

function grant() {
  permission.mockResolvedValue({ status: 'granted' } as Location.LocationPermissionResponse);
  position.mockResolvedValue({
    coords: DEVICE,
    timestamp: 0,
  } as Location.LocationObject);
}

async function renderScreen(eventId = launchEvent.id, tabBarHeight?: number) {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>
        <BottomTabBarHeightContext.Provider value={tabBarHeight}>
          <ZonesScreen eventId={eventId} />
        </BottomTabBarHeightContext.Provider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  grant();
  recommended = () => jsonResponse(received);
  fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const { pathname } = urlOf(input as RequestInfo);
    // The events of the map, where the title of the event is looked up.
    if (pathname === '/api/events/active') return jsonResponse([meteorShowerEvent]);
    if (pathname === '/api/events/upcoming') return jsonResponse([launchEvent]);
    if (pathname === '/api/observation-zones/recommended') return recommended();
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

describe('ZonesScreen recommended zones (TG-72)', () => {
  it('asks the API for the zones around the position of the person', async () => {
    await renderScreen();

    await screen.findByText(darkValley.name);
    const [search] = zoneRequests();
    expect(Number(search.get('lat'))).toBe(DEVICE.latitude);
    expect(Number(search.get('lon'))).toBe(DEVICE.longitude);
    expect(zoneRequests()).toHaveLength(1);
  });

  it('lists the zones in the order of the API, headed by the event, once', async () => {
    await renderScreen();

    await screen.findByText(darkValley.name);
    expect(screen.getByLabelText(t('zones.list.label'))).toBeTruthy();
    const names = received.map((zone) => zone.name);
    const shown = screen
      .getAllByText(new RegExp(`^(${names.join('|')})$`))
      .map((text) => text.props.children);
    expect(shown).toEqual(names);
    // The title of the event is the header of the list: it appears once, not twice.
    expect(screen.getAllByText(launchEvent.title)).toHaveLength(1);
  });

  it('keeps the title of the event while the zones load', async () => {
    recommended = () => new Promise<Response>(() => undefined);
    await renderScreen();

    expect(await screen.findByLabelText(t('zones.loading'))).toBeTruthy();
    expect(screen.getByText(launchEvent.title)).toBeTruthy();
    expect(screen.queryByLabelText(t('zones.location.locating'))).toBeNull();
  });

  it('says there are no zones within the radius when the API gives none', async () => {
    recommended = () => jsonResponse([]);
    await renderScreen();

    expect(await screen.findByText(t('zones.empty'))).toBeTruthy();
    expect(screen.getByText(launchEvent.title)).toBeTruthy();
  });

  it('shows the error of the zones, and asks the API again with the retry button', async () => {
    let calls = 0;
    recommended = () => {
      calls += 1;
      // The hook already retries a transient failure once by itself: both attempts fail.
      return calls <= 2 ? problemResponse(503, 'SERVICE_UNAVAILABLE') : jsonResponse(received);
    };
    await renderScreen();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      errorMessage(i18n.t, 'SERVICE_UNAVAILABLE', true),
    );
    expect(screen.queryByText(darkValley.name)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: t('zones.retry') }));

    expect(await screen.findByText(darkValley.name)).toBeTruthy();
    expect(zoneRequests()).toHaveLength(3);
    // Retrying asks the API again, not the location.
    expect(permission).toHaveBeenCalledTimes(1);
    expect(position).toHaveBeenCalledTimes(1);
  });

  it('offers no retry when the error cannot be retried', async () => {
    recommended = () => problemResponse(422, 'VALIDATION_ERROR');
    await renderScreen();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      errorMessage(i18n.t, 'VALIDATION_ERROR', false),
    );
    expect(screen.queryByRole('button', { name: t('zones.retry') })).toBeNull();
  });

  it.each([
    [
      'the permission is denied',
      () =>
        permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse),
    ],
    [
      'the device cannot find the position',
      () => position.mockRejectedValue(new Error('Location services are disabled')),
    ],
    ['the position has not come yet', () => position.mockReturnValue(new Promise(() => undefined))],
  ])('asks the API nothing when %s', async (_, setUp) => {
    setUp();
    await renderScreen();

    await waitFor(() => expect(permission).toHaveBeenCalledTimes(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(zoneRequests()).toEqual([]);
    expect(screen.queryByLabelText(t('zones.list.label'))).toBeNull();
    expect(screen.queryByText(darkValley.name)).toBeNull();
    expect(screen.queryByText(t('zones.empty'))).toBeNull();
  });

  it('keeps the list clear of the floating tab bar (useTabBarInset)', async () => {
    await renderScreen(launchEvent.id, 83);

    const list = await screen.findByLabelText(t('zones.list.label'));
    expect(StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom).toBe(
      83 + buildTheme('dia').spacing.md,
    );
  });

  describe('keeps the branches without the location clear of the floating tab bar', () => {
    const expected = 83 + buildTheme('dia').spacing.md;

    function scrollPadding() {
      // RNTL 14 has no UNSAFE_*: the only scroll of these branches is the one with this prop.
      const [scroll] = screen.root!.queryAll((node) => node.props.contentContainerStyle != null);
      return StyleSheet.flatten(scroll.props.contentContainerStyle).paddingBottom;
    }

    it('when the permission is denied', async () => {
      permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
      await renderScreen(launchEvent.id, 83);
      await screen.findByText(t('zones.location.denied'));

      expect(scrollPadding()).toBe(expected);
    });

    it('when the position is not available', async () => {
      position.mockRejectedValueOnce(new Error('Location services are disabled'));
      await renderScreen(launchEvent.id, 83);
      await screen.findByText(t('zones.location.unavailable'));

      expect(scrollPadding()).toBe(expected);
    });

    it('while the position is being located', async () => {
      position.mockReturnValue(new Promise(() => undefined));
      await renderScreen(launchEvent.id, 83);
      await screen.findByLabelText(t('zones.location.locating'));

      expect(scrollPadding()).toBe(expected);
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
