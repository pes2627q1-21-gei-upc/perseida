import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { AccessibilityInfo, AppState, type AppStateStatus, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { launchEvent, meteorShowerEvent } from '../../../../__mocks__/events';
import { otherSpace, spotwiseLibrary, unvotedCafe } from '../../../../__mocks__/meetingPoints';
import i18n from '../../../shared/i18n';
import { saveTokens } from '../../auth/tokenStorage';
import { MeetingPointsScreen } from './MeetingPointsScreen';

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
const points = [spotwiseLibrary, unvotedCafe, otherSpace];

const t = (key: string, options?: Record<string, unknown>) => i18n.t(key, options);
// Each profile is a radio button or a tab (both say which one is on), as in ProfileSwitch.
const OPTION_ROLE = /^(radio|tab)$/;

let client: QueryClient;
let fetchSpy: jest.SpyInstance;
let meetingPoints: () => Response | Promise<Response>;

function urlOf(input: RequestInfo | URL): URL {
  if (typeof input === 'string') return new URL(input);
  return input instanceof URL ? input : new URL(input.url);
}

/** The query strings of the requests for meeting points, in order. */
function pointRequests(): URLSearchParams[] {
  return fetchSpy.mock.calls
    .map(([input]) => urlOf(input as RequestInfo))
    .filter((url) => url.pathname === '/api/meeting-points')
    .map((url) => url.searchParams);
}

function grantAt(latitude: number, longitude: number) {
  permission.mockResolvedValue({ status: 'granted' } as Location.LocationPermissionResponse);
  position.mockResolvedValue({
    coords: { latitude, longitude },
    timestamp: 0,
  } as Location.LocationObject);
}

/** Whether the option is announced as the chosen one, as a tab (selected) or a radio (checked). */
function isOn(element: { props: Record<string, unknown> }): boolean {
  const { props } = element;
  const state = (props.accessibilityState ?? {}) as { selected?: boolean; checked?: boolean };
  return (
    state.selected === true ||
    state.checked === true ||
    props['aria-selected'] === true ||
    props['aria-checked'] === true
  );
}

/**
 * The announce of AccessibilityInfo is already a jest.fn() of the setup: spyOn gives back that
 * same mock and restoreAllMocks does not empty its calls, so they are cleared here.
 */
function announceSpy() {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  announce.mockClear();
  return announce;
}

async function renderScreen(eventId = launchEvent.id, useLocation = true) {
  const view = await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>
        <MeetingPointsScreen eventId={eventId} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  if (useLocation) {
    await fireEvent.press(
      await screen.findByRole('button', { name: t('meetingPoints.location.useLocation') }),
    );
  }
  return view;
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  grantAt(DEVICE.latitude, DEVICE.longitude);
  meetingPoints = () => jsonResponse(points);
  fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const { pathname } = urlOf(input as RequestInfo);
    // The events of the map, where the title of the event is looked up.
    if (pathname === '/api/events/active') return jsonResponse([meteorShowerEvent]);
    if (pathname === '/api/events/upcoming') return jsonResponse([launchEvent]);
    if (pathname === '/api/meeting-points') return meetingPoints();
    throw new Error(`unexpected request to ${pathname}`);
  });
});

afterEach(() => {
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('MeetingPointsScreen (TG-352)', () => {
  it('is headed by the title of the meeting points', async () => {
    await renderScreen();

    expect(await screen.findByRole('header', { name: t('meetingPoints.title') })).toBeTruthy();
  });

  it('names the event the places are recommended for (criterion 4)', async () => {
    await renderScreen();

    expect(await screen.findByText(launchEvent.title)).toBeTruthy();
  });

  it('waits for the person to ask before requesting location (criterion 1)', async () => {
    await renderScreen(launchEvent.id, false);

    expect(permission).not.toHaveBeenCalled();
    expect(position).not.toHaveBeenCalled();
    await fireEvent.press(
      screen.getByRole('button', { name: t('meetingPoints.location.useLocation') }),
    );

    await screen.findByText(spotwiseLibrary.name);
    expect(permission).toHaveBeenCalledTimes(1);
    expect(position).toHaveBeenCalledTimes(1);
  });

  it('shows that it is locating, and asks the API nothing, while the position comes (criterion 1)', async () => {
    position.mockReturnValue(new Promise(() => undefined));
    await renderScreen();

    await waitFor(() => expect(permission).toHaveBeenCalledTimes(1));
    // The host view of the native spinner of ActivityIndicator.
    const spinners = screen.root!.queryAll(
      (node) => typeof node.type === 'string' && /ActivityIndicator/.test(node.type),
    );
    expect(spinners.length).toBeGreaterThan(0);
    const [spinner] = spinners;
    // The spinner says what it waits for to screen readers, with a real text.
    expect(typeof spinner.props.accessibilityLabel).toBe('string');
    expect(spinner.props.accessibilityLabel.length).toBeGreaterThan(0);
    expect(spinner.props.accessibilityLabel).not.toMatch(/^meetingPoints\./);
    expect(pointRequests()).toEqual([]);
    expect(screen.queryByLabelText(t('meetingPoints.list.label'))).toBeNull();
  });

  it('shows the watch party places around the person by default (criteria 1 and 4)', async () => {
    await renderScreen();

    expect(await screen.findByText(spotwiseLibrary.name)).toBeTruthy();
    expect(screen.getByText(unvotedCafe.name)).toBeTruthy();
    expect(screen.getByText(otherSpace.name)).toBeTruthy();
    expect(screen.getByLabelText(t('meetingPoints.list.label'))).toBeTruthy();
    const [search] = pointRequests();
    expect(search.get('profile')).toBe('watch_party');
    expect(Number(search.get('lat'))).toBe(DEVICE.latitude);
    expect(Number(search.get('lon'))).toBe(DEVICE.longitude);
  });

  it('offers the two profiles, with the watch party chosen (criterion 4)', async () => {
    await renderScreen();
    await screen.findByText(spotwiseLibrary.name);

    expect(screen.getByLabelText(t('meetingPoints.profile.label'))).toBeTruthy();
    const watchParty = screen.getByRole(OPTION_ROLE, {
      name: t('meetingPoints.profile.watch_party'),
    });
    const study = screen.getByRole(OPTION_ROLE, { name: t('meetingPoints.profile.study') });
    expect(isOn(watchParty)).toBe(true);
    expect(isOn(study)).toBe(false);
  });

  it('asks for the study places when the person picks the study profile (criterion 4)', async () => {
    await renderScreen();
    await screen.findByText(spotwiseLibrary.name);

    await fireEvent.press(
      screen.getByRole(OPTION_ROLE, { name: t('meetingPoints.profile.study') }),
    );

    await waitFor(() => expect(pointRequests()).toHaveLength(2));
    const second = pointRequests()[1];
    expect(second.get('profile')).toBe('study');
    expect(Number(second.get('lat'))).toBe(DEVICE.latitude);
    expect(Number(second.get('lon'))).toBe(DEVICE.longitude);
    expect(isOn(screen.getByRole(OPTION_ROLE, { name: t('meetingPoints.profile.study') }))).toBe(
      true,
    );
    // Changing the profile asks the API again, not the location.
    expect(permission).toHaveBeenCalledTimes(1);
  });

  it('shows the message of unavailability when Spotwise does not answer (criterion 5)', async () => {
    meetingPoints = () => problemResponse(503, 'MEETING_POINTS_UNAVAILABLE');
    await renderScreen();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Ara no podem recomanar locals. Torna-ho a provar d'aquí a una estona.",
    );
    expect(screen.queryByText(spotwiseLibrary.name)).toBeNull();
  });

  it('asks the API again with the retry button of the list', async () => {
    let calls = 0;
    meetingPoints = () => {
      calls += 1;
      return calls === 1
        ? problemResponse(503, 'MEETING_POINTS_UNAVAILABLE')
        : jsonResponse(points);
    };
    await renderScreen();
    await screen.findByRole('alert');

    await fireEvent.press(screen.getByRole('button', { name: t('meetingPoints.retry') }));

    expect(await screen.findByText(spotwiseLibrary.name)).toBeTruthy();
    expect(pointRequests()).toHaveLength(2);
    // Retrying asks the API again, not the location.
    expect(permission).toHaveBeenCalledTimes(1);
  });

  describe('without the location of the person (criterion 1)', () => {
    it('says so and recommends nothing when the person denies the permission', async () => {
      permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
      await renderScreen();

      const message = t('meetingPoints.location.denied');
      expect(message).not.toBe('meetingPoints.location.denied');
      expect(await screen.findByText(message)).toBeTruthy();
      expect(position).not.toHaveBeenCalled();
      expect(pointRequests()).toEqual([]);
      expect(screen.queryByLabelText(t('meetingPoints.list.label'))).toBeNull();
      expect(screen.queryByText(spotwiseLibrary.name)).toBeNull();
    });

    it('says so and recommends nothing when the device cannot find the position', async () => {
      position.mockRejectedValue(new Error('Location services are disabled'));
      await renderScreen();

      const message = t('meetingPoints.location.unavailable');
      expect(message).not.toBe('meetingPoints.location.unavailable');
      // Not the same as a denied permission: here the person can turn the location on.
      expect(message).not.toBe(t('meetingPoints.location.denied'));
      expect(await screen.findByText(message)).toBeTruthy();
      expect(pointRequests()).toEqual([]);
      expect(screen.queryByLabelText(t('meetingPoints.list.label'))).toBeNull();
    });

    it.each([
      ['denied', 'meetingPoints.location.denied'],
      ['unavailable', 'meetingPoints.location.unavailable'],
    ] as const)('announces on iOS that the location is %s (WCAG 4.1.3)', async (status, key) => {
      // jest-expo runs as iOS, where a status is announced explicitly.
      if (status === 'denied') {
        permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
      } else {
        position.mockRejectedValue(new Error('Location services are disabled'));
      }
      const announce = announceSpy();
      await renderScreen();

      await screen.findByText(t(key));
      expect(announce).toHaveBeenCalledWith(t(key));
    });

    it('offers to try again when the device cannot find the position, and asks for it again', async () => {
      position.mockRejectedValueOnce(new Error('Location services are disabled'));
      await renderScreen();
      await screen.findByText(t('meetingPoints.location.unavailable'));
      const label = t('meetingPoints.location.retry');
      expect(label).not.toBe('meetingPoints.location.retry');

      await fireEvent.press(screen.getByRole('button', { name: label }));

      expect(await screen.findByText(spotwiseLibrary.name)).toBeTruthy();
      expect(position).toHaveBeenCalledTimes(2);
      expect(pointRequests()).toHaveLength(1);
    });

    it('offers no button to try again when the permission is denied: it is given in the settings', async () => {
      permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
      await renderScreen();
      await screen.findByText(t('meetingPoints.location.denied'));

      expect(screen.queryByRole('button', { name: t('meetingPoints.location.retry') })).toBeNull();
    });
  });

  describe('back to the app with the permission given in the settings (criterion 1)', () => {
    /** Listeners of AppState 'change', so a test can bring the app back to the foreground. */
    let appStateListeners: ((state: AppStateStatus) => void)[] = [];

    beforeEach(() => {
      appStateListeners = [];
      jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
        if (type === 'change') appStateListeners.push(listener as (state: AppStateStatus) => void);
        return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
      });
    });

    it('waits for an explicit location action after permission changes in settings', async () => {
      permission.mockResolvedValueOnce({
        status: 'denied',
      } as Location.LocationPermissionResponse);
      await renderScreen();
      await screen.findByText(t('meetingPoints.location.denied'));
      expect(position).not.toHaveBeenCalled();
      expect(pointRequests()).toEqual([]);

      // The person gives the permission in the settings and comes back to the app.
      currentPermission.mockResolvedValue({
        status: 'granted',
      } as Location.LocationPermissionResponse);
      await act(async () => {
        for (const listener of appStateListeners) listener('active');
      });

      expect(position).not.toHaveBeenCalled();
      await fireEvent.press(
        await screen.findByRole('button', { name: t('meetingPoints.location.useLocation') }),
      );
      expect(await screen.findByText(spotwiseLibrary.name)).toBeTruthy();
      expect(permission).toHaveBeenCalledTimes(2);
      expect(position).toHaveBeenCalledTimes(1);
      const [search] = pointRequests();
      expect(Number(search.get('lat'))).toBe(DEVICE.latitude);
      expect(Number(search.get('lon'))).toBe(DEVICE.longitude);
    });
  });
});

describe('MeetingPointsScreen back button (TG-352)', () => {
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

describe('MeetingPointsScreen states (TG-352)', () => {
  const locatingLabel = () => t('meetingPoints.location.locating');

  it('shows only the spinner of the location while locating', async () => {
    position.mockReturnValue(new Promise(() => undefined));
    await renderScreen();
    await waitFor(() => expect(permission).toHaveBeenCalledTimes(1));

    expect(screen.getByLabelText(locatingLabel())).toBeTruthy();
    expect(screen.queryByLabelText(t('meetingPoints.profile.label'))).toBeNull();
    expect(screen.queryByLabelText(t('meetingPoints.loading'))).toBeNull();
    expect(screen.queryByText(t('meetingPoints.location.denied'))).toBeNull();
    expect(screen.queryByText(t('meetingPoints.location.unavailable'))).toBeNull();
  });

  it('says the places are loading, not that there are none, while the API answers', async () => {
    meetingPoints = () => new Promise(() => undefined);
    await renderScreen();

    expect(await screen.findByLabelText(t('meetingPoints.loading'))).toBeTruthy();
    expect(screen.queryByText(t('meetingPoints.empty'))).toBeNull();
    // Once the position is here, the spinner of the location is gone.
    expect(screen.queryByLabelText(locatingLabel())).toBeNull();
  });

  it('says there are no places nearby when the API finds none', async () => {
    meetingPoints = () => jsonResponse([]);
    await renderScreen();

    expect(await screen.findByText(t('meetingPoints.empty'))).toBeTruthy();
    expect(screen.queryByLabelText(t('meetingPoints.loading'))).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('once granted shows the places without the spinner nor the messages of the location', async () => {
    await renderScreen();
    await screen.findByText(spotwiseLibrary.name);

    expect(screen.queryByLabelText(locatingLabel())).toBeNull();
    expect(screen.queryByText(t('meetingPoints.location.denied'))).toBeNull();
    expect(screen.queryByText(t('meetingPoints.location.unavailable'))).toBeNull();
  });

  it('without the permission shows neither the profiles nor the list, not even loading', async () => {
    permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
    await renderScreen();
    await screen.findByText(t('meetingPoints.location.denied'));

    expect(screen.queryByLabelText(t('meetingPoints.profile.label'))).toBeNull();
    expect(screen.queryByLabelText(t('meetingPoints.loading'))).toBeNull();
    expect(screen.queryByLabelText(locatingLabel())).toBeNull();
    expect(screen.queryByText(t('meetingPoints.location.unavailable'))).toBeNull();
  });

  it('without the position shows neither the profiles nor the list, and not the denied text', async () => {
    position.mockRejectedValue(new Error('Location services are disabled'));
    await renderScreen();
    await screen.findByText(t('meetingPoints.location.unavailable'));

    expect(screen.queryByLabelText(t('meetingPoints.profile.label'))).toBeNull();
    expect(screen.queryByLabelText(t('meetingPoints.loading'))).toBeNull();
    expect(screen.queryByText(t('meetingPoints.location.denied'))).toBeNull();
  });
});

describe('MeetingPointsScreen announcements of the location (TG-352, WCAG 4.1.3)', () => {
  function deny() {
    permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
  }

  it.each(['android', 'web'] as const)(
    'does not announce explicitly on %s: the polite live region reads it',
    async (os) => {
      jest.replaceProperty(Platform, 'OS', os);
      deny();
      const announce = announceSpy();
      await renderScreen();

      const message = await screen.findByText(t('meetingPoints.location.denied'));
      expect(message).toHaveProp('accessibilityLiveRegion', 'polite');
      expect(announce).not.toHaveBeenCalledWith(t('meetingPoints.location.denied'));
    },
  );

  it('announces the message again when it changes, as with the language', async () => {
    deny();
    const announce = announceSpy();
    await renderScreen();
    await screen.findByText(t('meetingPoints.location.denied'));
    try {
      await act(async () => {
        await i18n.changeLanguage('es');
      });

      const spanish = i18n.t('meetingPoints.location.denied');
      expect(await screen.findByText(spanish)).toBeTruthy();
      expect(announce).toHaveBeenLastCalledWith(spanish);
    } finally {
      await act(async () => {
        await i18n.changeLanguage('ca');
      });
    }
  });
});

// Review of TG-352: on a short screen (a phone in landscape, large text) the top of the page
// must not be cut off. Whatever the mechanism (a ScrollView, the header of the list), what is
// above the places scrolls, so the retry of an unavailable location can always be reached.
describe('MeetingPointsScreen on a short screen (TG-352, WCAG 1.4.10)', () => {
  /** Whether a host ancestor of the element scrolls (a ScrollView, or the one of a FlatList). */
  function scrolls(element: ReturnType<typeof screen.getByText>): boolean {
    for (let node = element.parent; node; node = node.parent) {
      if (node.type === 'RCTScrollView') return true;
    }
    return false;
  }

  it('scrolls the title of the event and the profiles with the places', async () => {
    await renderScreen();
    // The places already scroll, in the list: the helper sees it.
    expect(scrolls(await screen.findByText(spotwiseLibrary.name))).toBe(true);

    expect(scrolls(screen.getByText(launchEvent.title))).toBe(true);
    expect(scrolls(screen.getByLabelText(t('meetingPoints.profile.label')))).toBe(true);
  });

  it('scrolls the message and the retry button when the device cannot find the position', async () => {
    position.mockRejectedValue(new Error('Location services are disabled'));
    await renderScreen();

    expect(scrolls(await screen.findByText(t('meetingPoints.location.unavailable')))).toBe(true);
    expect(scrolls(screen.getByRole('button', { name: t('meetingPoints.location.retry') }))).toBe(
      true,
    );
  });

  it('scrolls the message when the permission is denied', async () => {
    permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
    await renderScreen();

    expect(scrolls(await screen.findByText(t('meetingPoints.location.denied')))).toBe(true);
  });
});
