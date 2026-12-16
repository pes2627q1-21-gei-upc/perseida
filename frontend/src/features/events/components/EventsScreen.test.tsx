import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { BottomTabBarHeightContext } from 'expo-router/tabs';
import {
  AccessibilityInfo,
  AppState,
  type AppStateStatus,
  Platform,
  StyleSheet,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { launchEvent, lunarEvent, solarEvent } from '../../../../__mocks__/events';
import { freezeUpdatedAt, setConnection, updatedAtText } from '../../../../__mocks__/updatedAt';
import EventsRoute from '../../../app/(app)/events/index';
import i18n from '../../../shared/i18n';
import { buildTheme, spacing, touch } from '../../../shared/theme';
import { saveTokens } from '../../auth/tokenStorage';
import { EventSearchFiltersProvider } from '../EventSearchFiltersContext';
import { formatEventWhen } from '../formatEvent';
import { EventsScreen } from './EventsScreen';

const mockRouter = { back: jest.fn(), canGoBack: jest.fn(() => true), push: jest.fn() };
// Whether the Events tab is the screen on top (TG-671): false as if another screen had been
// pushed over it, since the router is a mock here.
let mockFocused = true;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useIsFocused: () => mockFocused }));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  ...jest.requireActual('../../../../__mocks__/react-native-reanimated'),
}));

// Phone layout unless a test asks for a wide screen (TG-671).
let mockWide = false;
jest.mock('../useIsWide', () => ({ useIsWide: () => mockWide }));

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  getForegroundPermissionsAsync: jest.fn(),
}));

// Each BlurView is a View with a test id, so the test can count them (RNTL 14 has no UNSAFE_*).
jest.mock('expo-blur', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    BlurView: (props: object) => createElement(View, { ...props, testID: 'blur-view' }),
  };
});

// SecureStore is native: an in-memory store stands in for the device keychain (TG-53: the
// subscriptions need the session).
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const permission = jest.mocked(Location.requestForegroundPermissionsAsync);
const position = jest.mocked(Location.getCurrentPositionAsync);
const currentPermission = jest.mocked(Location.getForegroundPermissionsAsync);

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const BARCELONA = { latitude: 41.3874, longitude: 2.1686 };

// The texts of TG-51 are new keys: the tests read them in Catalan from the locales, and
// locales.test.ts makes sure the three languages have them.
const t = i18n.t.bind(i18n);
const CATEGORIES = () => t('events.search.categories');
const NEAR = () => t('events.search.near.label');

let client: QueryClient;
let fetchSpy: jest.SpyInstance;

function urlOf(input: RequestInfo | URL): URL {
  if (typeof input === 'string') return new URL(input);
  return input instanceof URL ? input : new URL(input.url);
}

type Route = (url: URL) => Response | Promise<Response>;

/**
 * Subscription endpoints (TG-53): by default no subscription, and PUT and DELETE that succeed.
 * Each test can replace them before rendering.
 */
let subscriptionsApi: { mine: Route; subscribe: Route; unsubscribe: Route };

function methodOf(input: RequestInfo | URL, init?: RequestInit): string {
  if (typeof input === 'object' && 'method' in input) return input.method;
  return init?.method ?? 'GET';
}

/** Answers GET /api/events; by default with a launch (with a location) and the full moon. */
function mockSearchApi(route: Route = () => jsonResponse([launchEvent, lunarEvent])) {
  fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = urlOf(input);
    const method = methodOf(input, init);
    if (url.pathname === '/api/events') return route(url);
    if (url.pathname === '/api/me/subscriptions') return subscriptionsApi.mine(url);
    if (/^\/api\/events\/[^/]+\/subscription$/.test(url.pathname)) {
      if (method === 'PUT') return subscriptionsApi.subscribe(url);
      if (method === 'DELETE') return subscriptionsApi.unsubscribe(url);
    }
    throw new Error(`unexpected request ${method} ${url.pathname}`);
  });
}

/** Query of the last request to /api/events. */
function lastQuery(): URLSearchParams {
  const calls = fetchSpy.mock.calls.filter(([input]) => urlOf(input).pathname === '/api/events');
  expect(calls.length).toBeGreaterThan(0);
  return urlOf(calls[calls.length - 1][0]).searchParams;
}

/** Paths of the requests sent with `method` to the subscription of an event. */
function subscriptionRequests(method: 'PUT' | 'DELETE'): string[] {
  return fetchSpy.mock.calls
    .filter(([input, init]) => methodOf(input, init) === method)
    .map(([input]) => urlOf(input).pathname);
}

/** How many times the screen asked for the subscriptions of the session. */
function subscriptionsFetches(): number {
  return fetchSpy.mock.calls.filter(([input]) => urlOf(input).pathname === '/api/me/subscriptions')
    .length;
}

/** Today in UTC plus `days`, as YYYY-MM-DD. */
function utcDay(days = 0): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days))
    .toISOString()
    .slice(0, 10);
}

function grantLocation() {
  permission.mockResolvedValue({ status: 'granted' } as Location.LocationPermissionResponse);
  position.mockResolvedValue({ coords: BARCELONA, timestamp: 0 } as Location.LocationObject);
}

async function renderScreen(
  Screen: () => React.JSX.Element = EventsScreen,
  width = SAFE_AREA.frame.width,
  height = SAFE_AREA.frame.height,
  tabBarHeight = 0,
) {
  return render(
    <SafeAreaProvider
      initialMetrics={{ ...SAFE_AREA, frame: { ...SAFE_AREA.frame, width, height } }}
    >
      <BottomTabBarHeightContext.Provider value={tabBarHeight}>
        <QueryClientProvider client={client}>
          <EventSearchFiltersProvider>
            <Screen />
          </EventSearchFiltersProvider>
        </QueryClientProvider>
      </BottomTabBarHeightContext.Provider>
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  subscriptionsApi = {
    mine: () => jsonResponse([]),
    subscribe: () => new Response(null, { status: 201 }),
    unsubscribe: () => new Response(null, { status: 204 }),
  };
  mockSearchApi();
});

afterEach(() => {
  mockFocused = true;
  mockWide = false;
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('Events tab: filterable list of events (TG-51)', () => {
  it('TG-361 exposes the personal-events tab to E2E', async () => {
    await renderScreen();
    expect(screen.getByTestId('events-tabs-mine')).toBeOnTheScreen();
  });
  it('is the screen of the Events tab, no longer a «coming soon» screen', async () => {
    await renderScreen(EventsRoute);

    expect(screen.getByLabelText(CATEGORIES())).toBeTruthy();
    expect(screen.queryByText('Pròximament')).toBeNull();
  });

  describe('list (criterion 6)', () => {
    it('lists the events with their title, translated category and dates in local time', async () => {
      await renderScreen();

      expect(await screen.findByText(launchEvent.title)).toBeTruthy();
      expect(screen.getByText(lunarEvent.title)).toBeTruthy();
      expect(screen.getByLabelText(/^Full Moon, Lluna, /)).toBeTruthy();
      expect(screen.getByLabelText(/, Llançament, /)).toBeTruthy();
      expect(screen.getByText(formatEventWhen(lunarEvent, 'ca'))).toBeTruthy();
      expect(screen.getByText(formatEventWhen(launchEvent, 'ca'))).toBeTruthy();
    });

    it('makes each row a button that opens the summary of the event (TG-671)', async () => {
      await renderScreen();
      await screen.findByText(lunarEvent.title);

      expect(screen.getByRole('button', { name: /^Full Moon, / })).toBeTruthy();
    });

    it('asks by default for every category in the next 30 days, without location', async () => {
      await renderScreen();
      await screen.findByText(lunarEvent.title);

      const query = lastQuery();
      expect(query.get('from')).toBe(utcDay());
      expect(query.get('to')).toBe(utcDay(30));
      expect(query.has('category')).toBe(false);
      expect(query.has('lat')).toBe(false);
      expect(query.has('lon')).toBe(false);
      expect(query.has('radius_km')).toBe(false);
      expect(
        screen.getByRole('radio', { name: t('events.search.range.days30'), checked: true }),
      ).toBeTruthy();
      expect(screen.getByRole('switch', { name: NEAR() }).props.value).toBe(false);
    });

    it('shows no distance while «Near me» is off', async () => {
      await renderScreen();
      await screen.findByText(launchEvent.title);

      expect(screen.queryByText(t('events.search.distance', { distance: '7.391' }))).toBeNull();
    });

    it('opens the events map from its header', async () => {
      await renderScreen();

      await fireEvent.press(screen.getByRole('button', { name: t('events.search.openMap') }));

      expect(mockRouter.push).toHaveBeenCalledWith('/map');
    });

    it('keeps the last event and filter controls above the floating bar at 320×640', async () => {
      const tabBarHeight = 76;
      await renderScreen(EventsScreen, 320, 640, tabBarHeight);

      const list = screen.getByTestId('events-list');
      expect(
        StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom,
      ).toBeGreaterThanOrEqual(tabBarHeight + spacing.lg);
    });
  });

  describe('category filter (criterion 6)', () => {
    it('offers one chip per category inside a named group, none chosen', async () => {
      await renderScreen();

      expect(screen.getByLabelText(CATEGORIES())).toBeTruthy();
      for (const name of ['Lluna', 'Sol', "Pluja d'estels", 'Llançament']) {
        expect(screen.getByRole('checkbox', { name, checked: false })).toBeTruthy();
      }
    });

    it.each([
      { name: 'narrow phone', width: 360, wide: false },
      { name: 'wide screen', width: 1280, wide: true },
    ])(
      'TG-867 criterion 1 gives every category the same width at a $name viewport',
      async ({ width, wide }) => {
        mockWide = wide;
        await renderScreen(EventsScreen, width);

        const group = screen.getByLabelText(CATEGORIES());
        const rows = group.children.filter((child) => typeof child !== 'string');
        expect(rows).toHaveLength(2);
        expect(StyleSheet.flatten(group.props.style)).toMatchObject({ gap: spacing.sm });
        for (const row of rows) {
          expect(within(row).getAllByRole('checkbox')).toHaveLength(2);
          expect(StyleSheet.flatten(row.props.style)).toMatchObject({
            flexDirection: 'row',
            gap: spacing.sm,
          });
        }
        const labels = [
          t('events.category.lunar'),
          t('events.category.solar'),
          t('events.category.meteor_shower'),
          t('events.category.launch'),
        ];
        const widthRules = labels.map((label) => {
          let node = screen.getByRole('checkbox', { name: label });
          while (node !== group) {
            const style = StyleSheet.flatten(node.props.style);
            if (style) {
              if (style.width !== undefined) return `width:${style.width}`;
              if (style.flexBasis !== undefined && style.flexBasis !== 'auto') {
                return `basis:${style.flexBasis}`;
              }
              if (style.flex === 1) return 'flex:1';
            }
            if (!node.parent) break;
            node = node.parent;
          }
          return null;
        });

        expect(widthRules.every((rule) => rule !== null)).toBe(true);
        expect(new Set(widthRules.map((rule) => JSON.stringify(rule))).size).toBe(1);
      },
    );

    it('asks only for the chosen categories, and shows all of them again when none is left', async () => {
      // With categories the API answers only the full moon; without them, both events.
      mockSearchApi((url) =>
        jsonResponse(url.searchParams.has('category') ? [lunarEvent] : [launchEvent, lunarEvent]),
      );
      await renderScreen();
      await screen.findByText(launchEvent.title);

      await fireEvent.press(screen.getByRole('checkbox', { name: 'Lluna' }));
      await fireEvent.press(screen.getByRole('checkbox', { name: 'Sol' }));

      await waitFor(() => expect(lastQuery().getAll('category')).toEqual(['lunar', 'solar']));
      expect(screen.getByRole('checkbox', { name: 'Lluna', checked: true })).toBeTruthy();
      await waitFor(() => expect(screen.queryByText(launchEvent.title)).toBeNull());

      await fireEvent.press(screen.getByRole('checkbox', { name: 'Lluna' }));
      await fireEvent.press(screen.getByRole('checkbox', { name: 'Sol' }));

      // No category is the first query again: its fresh results come back from the cache.
      expect(await screen.findByText(launchEvent.title)).toBeTruthy();
      expect(screen.getByText(lunarEvent.title)).toBeTruthy();
      expect(screen.getByRole('checkbox', { name: 'Lluna', checked: false })).toBeTruthy();
      expect(screen.getByRole('checkbox', { name: 'Sol', checked: false })).toBeTruthy();
    });
  });

  describe('date filter (criterion 6)', () => {
    it('offers the ranges of 7, 30 and 90 days inside a named group', async () => {
      await renderScreen();

      expect(screen.getByLabelText(t('events.search.range.label'))).toBeTruthy();
      for (const key of ['days7', 'days30', 'days90']) {
        expect(screen.getByRole('radio', { name: t(`events.search.range.${key}`) })).toBeTruthy();
      }
    });

    it('asks for the next 7 days when that range is chosen', async () => {
      await renderScreen();
      await screen.findByText(lunarEvent.title);

      await fireEvent.press(screen.getByRole('radio', { name: t('events.search.range.days7') }));

      await waitFor(() => expect(lastQuery().get('to')).toBe(utcDay(7)));
      expect(lastQuery().get('from')).toBe(utcDay());
      expect(
        screen.getByRole('radio', { name: t('events.search.range.days7'), checked: true }),
      ).toBeTruthy();
    });
  });

  describe('«Near me» (criteria 6 and 7)', () => {
    it('waits for “Use my location” after the person turns the filter on', async () => {
      grantLocation();
      await renderScreen();
      await screen.findByText(lunarEvent.title);
      expect(permission).not.toHaveBeenCalled();

      await fireEvent(screen.getByRole('switch', { name: NEAR() }), 'valueChange', true);
      expect(permission).not.toHaveBeenCalled();
      await fireEvent.press(
        screen.getByRole('button', { name: t('events.search.near.useLocation') }),
      );

      await waitFor(() => expect(permission).toHaveBeenCalledTimes(1));
    });

    it('says it is locating while the position comes', async () => {
      permission.mockResolvedValue({ status: 'granted' } as Location.LocationPermissionResponse);
      position.mockReturnValue(new Promise(() => undefined));
      await renderScreen();

      await turnNearOn();

      expect(await screen.findByText(t('events.search.near.locating'))).toBeTruthy();
    });

    it('asks with the position of the device and shows the distance of the events with a place', async () => {
      grantLocation();
      await renderScreen();
      await screen.findByText(lunarEvent.title);

      await turnNearOn();

      await waitFor(() => expect(lastQuery().get('lat')).toBe('41.3874'));
      expect(lastQuery().get('lon')).toBe('2.1686');
      expect(lastQuery().has('radius_km')).toBe(false);
      // Barcelona - Cape Canaveral, about 7391 km (haversine).
      const distance = t('events.search.distance', { distance: '7.391' });
      expect(await screen.findByText(distance)).toBeTruthy();
      expect(screen.getAllByText(distance)).toHaveLength(1);
      expect(screen.getByRole('switch', { name: NEAR() }).props.value).toBe(true);
    });

    it('turns off with an explanation when the permission is denied, and the other filters keep working', async () => {
      permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
      await renderScreen();
      await screen.findByText(lunarEvent.title);

      await turnNearOn();

      expect(await screen.findByText(t('events.search.near.denied'))).toBeTruthy();
      const near = screen.getByRole('switch', { name: NEAR() });
      expect(near).toBeDisabled();
      expect(near.props.value).toBe(false);
      expect(position).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByRole('checkbox', { name: 'Lluna' }));

      await waitFor(() => expect(lastQuery().getAll('category')).toEqual(['lunar']));
      expect(lastQuery().has('lat')).toBe(false);
      expect(lastQuery().has('lon')).toBe(false);
    });
  });

  describe('states (criterion 8)', () => {
    it('shows that the events are loading', async () => {
      jest.restoreAllMocks();
      mockSearchApi(() => new Promise<Response>(() => undefined));

      await renderScreen();

      expect(screen.getByLabelText('Carregant esdeveniments')).toBeTruthy();
    });

    it('says so when no event matches the filters', async () => {
      jest.restoreAllMocks();
      mockSearchApi(() => jsonResponse([]));

      await renderScreen();

      expect(await screen.findByText(t('events.search.empty'))).toBeTruthy();
    });

    it('shows an error with a retry button that asks again', async () => {
      jest.restoreAllMocks();
      let calls = 0;
      mockSearchApi(() => {
        calls += 1;
        // The hook retries a transient error once: both attempts fail.
        return calls <= 2 ? problemResponse(500, 'INTERNAL_ERROR') : jsonResponse([lunarEvent]);
      });
      await renderScreen();

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Alguna cosa ha anat malament. Torna-ho a provar.',
      );
      await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

      expect(await screen.findByText(lunarEvent.title)).toBeTruthy();
      expect(calls).toBe(3);
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  describe('accessibility (criterion 9)', () => {
    it('announces how many events the filters found', async () => {
      await renderScreen();

      const results = t('events.search.results', { count: 2 });
      expect(results).toContain('2');
      const announcement = await screen.findByText(results);
      expect(announcement).toHaveProp('accessibilityLiveRegion', 'polite');
      expect(announcement).toHaveProp('aria-live', 'polite');
    });

    it('announces the new count after filtering', async () => {
      await renderScreen();
      await screen.findByText(t('events.search.results', { count: 2 }));
      jest.restoreAllMocks();
      mockSearchApi(() => jsonResponse([lunarEvent]));

      await fireEvent.press(screen.getByRole('checkbox', { name: 'Lluna' }));

      const results = t('events.search.results', { count: 1 });
      expect(results).not.toBe(t('events.search.results', { count: 2 }));
      expect(await screen.findByText(results)).toHaveProp('accessibilityLiveRegion', 'polite');
    });

    it('names the «Near me» switch', async () => {
      await renderScreen();

      expect(NEAR()).not.toBe('events.search.near.label');
      expect(screen.getByRole('switch', { name: NEAR() })).toBeTruthy();
    });

    it('gives the «Near me» switch a touch target of at least touch.min in both directions', async () => {
      await renderScreen();

      // The native iOS switch is 51×31 pt: the hitSlop has to make up the rest up to touch.min.
      const { hitSlop } = screen.getByRole('switch', { name: NEAR() }).props;
      expect(51 + (hitSlop?.left ?? 0) + (hitSlop?.right ?? 0)).toBeGreaterThanOrEqual(touch.min);
      expect(31 + (hitSlop?.top ?? 0) + (hitSlop?.bottom ?? 0)).toBeGreaterThanOrEqual(touch.min);
    });
  });
});

/** A response the test sends when it wants, to see the state in between. */
function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function denyLocation() {
  permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
}

/** Permission granted, but the position cannot be read (location services off). */
function locationUnavailable() {
  permission.mockResolvedValue({ status: 'granted' } as Location.LocationPermissionResponse);
  position.mockRejectedValue(new Error('Location services are disabled'));
}

async function turnNearOn() {
  await fireEvent(screen.getByRole('switch', { name: NEAR() }), 'valueChange', true);
  const useLocation = screen.queryByRole('button', {
    name: t('events.search.near.useLocation'),
  });
  if (useLocation) await fireEvent.press(useLocation);
}

const results = (count: number) => t('events.search.results', { count });

/** Whether the list (an element that holds the rows of the events) is announced as busy. */
function listIsBusy(): boolean {
  const holdsRows = (node: { props: Record<string, unknown> }) =>
    typeof node.props.accessibilityLabel === 'string' &&
    node.props.accessibilityLabel.startsWith(`${lunarEvent.title}, `);
  return (
    (screen.root?.queryAll(
      (node) =>
        // Both: accessibilityState for native screen readers, aria-busy for the web.
        node.props.accessibilityState?.busy === true &&
        node.props['aria-busy'] === true &&
        node.queryAll(holdsRows).length > 0,
    ).length ?? 0) > 0
  );
}
const DISTANCE_TO_LAUNCH = () => t('events.search.distance', { distance: '7.391' });

describe('Events tab: review of TG-51', () => {
  describe('iOS announces the changes explicitly (accessibilitat.md, criterion 9)', () => {
    // jest-expo runs as iOS.
    it('announces the count of results, and the new one after filtering', async () => {
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
      mockSearchApi((url) =>
        jsonResponse(url.searchParams.has('category') ? [lunarEvent] : [launchEvent, lunarEvent]),
      );
      await renderScreen();

      await waitFor(() => expect(announce).toHaveBeenCalledWith(results(2)));
      await fireEvent.press(screen.getByRole('checkbox', { name: 'Lluna' }));

      await waitFor(() => expect(announce).toHaveBeenCalledWith(results(1)));
    });

    it('announces that no event matches the filters', async () => {
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
      mockSearchApi(() => jsonResponse([]));

      await renderScreen();

      await waitFor(() => expect(announce).toHaveBeenCalledWith(t('events.search.empty')));
    });

    it('announces that it is locating', async () => {
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
      permission.mockResolvedValue({ status: 'granted' } as Location.LocationPermissionResponse);
      position.mockReturnValue(new Promise(() => undefined));
      await renderScreen();

      await turnNearOn();

      await waitFor(() => expect(announce).toHaveBeenCalledWith(t('events.search.near.locating')));
    });

    it('announces that the permission is denied', async () => {
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
      denyLocation();
      await renderScreen();

      await turnNearOn();

      await waitFor(() => expect(announce).toHaveBeenCalledWith(t('events.search.near.denied')));
    });

    it('announces that the location is unavailable', async () => {
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
      locationUnavailable();
      await renderScreen();

      await turnNearOn();

      await waitFor(() =>
        expect(announce).toHaveBeenCalledWith(t('events.search.near.unavailable')),
      );
    });

    it.each(['android', 'web'] as const)(
      'does not announce explicitly on %s: the polite live region reads it',
      async (os) => {
        jest.replaceProperty(Platform, 'OS', os);
        const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
        await renderScreen();

        expect(await screen.findByText(results(2))).toHaveProp('accessibilityLiveRegion', 'polite');
        expect(announce).not.toHaveBeenCalledWith(results(2));
      },
    );
  });

  describe('contrast of the «Near me» switch (WCAG 1.4.11)', () => {
    it('draws the track of the switch when off with text.secondary of the theme', async () => {
      const { colors } = buildTheme('dia');

      await renderScreen();

      // On iOS (jest-expo) the native switch gets trackColor.false as tintColor.
      expect(screen.getByRole('switch', { name: NEAR() }).props.tintColor).toBe(
        colors.text.secondary,
      );
    });
  });

  describe('performance: no BlurView inside the rows', () => {
    it('mounts at most 3 BlurView with 10 events in the list', async () => {
      const many = Array.from({ length: 10 }, (_, index) => ({
        ...lunarEvent,
        id: `01a19288-a3f6-7576-a37b-8927650${String(index).padStart(5, '0')}`,
        title: `Event ${index + 1}`,
      }));
      mockSearchApi(() => jsonResponse(many));

      await renderScreen();

      await waitFor(() => expect(screen.getAllByLabelText(/^Event \d+, /)).toHaveLength(10));
      expect(
        screen.queryAllByTestId('blur-view', { includeHiddenElements: true }).length,
      ).toBeLessThanOrEqual(3);
    });
  });

  describe('results of the previous filters while the new ones come (placeholder data)', () => {
    it('marks the list busy and keeps the count until the new results arrive', async () => {
      const pending = deferred();
      mockSearchApi((url) =>
        url.searchParams.has('category')
          ? pending.promise
          : jsonResponse([launchEvent, lunarEvent]),
      );
      await renderScreen();
      await screen.findByText(results(2));
      expect(listIsBusy()).toBe(false);

      await fireEvent.press(screen.getByRole('checkbox', { name: 'Lluna' }));

      await waitFor(() => expect(listIsBusy()).toBe(true));
      expect(screen.getByText(results(2))).toBeTruthy();

      await act(async () => pending.resolve(jsonResponse([lunarEvent])));

      expect(await screen.findByText(results(1))).toBeTruthy();
      expect(listIsBusy()).toBe(false);
    });

    it('shows no distance until the results near the device arrive', async () => {
      grantLocation();
      const pending = deferred();
      mockSearchApi((url) =>
        url.searchParams.has('lat') ? pending.promise : jsonResponse([launchEvent, lunarEvent]),
      );
      await renderScreen();
      await screen.findByText(launchEvent.title);

      await turnNearOn();

      await waitFor(() => expect(lastQuery().get('lat')).toBe('41.3874'));
      // The rows on screen are the results without location: no distance for them yet.
      expect(screen.queryByText(DISTANCE_TO_LAUNCH())).toBeNull();

      await act(async () => pending.resolve(jsonResponse([launchEvent, lunarEvent])));

      expect(await screen.findByText(DISTANCE_TO_LAUNCH())).toBeTruthy();
    });
  });

  describe('location unavailable or permission changed (criterion 7)', () => {
    it('keeps the nearby filter selected when location is unavailable, with an explicit retry', async () => {
      permission.mockResolvedValue({ status: 'granted' } as Location.LocationPermissionResponse);
      position
        .mockRejectedValueOnce(new Error('Location services are disabled'))
        .mockResolvedValueOnce({ coords: BARCELONA, timestamp: 0 } as Location.LocationObject);
      await renderScreen();
      await screen.findByText(lunarEvent.title);

      await turnNearOn();

      expect(await screen.findByText(t('events.search.near.unavailable'))).toBeTruthy();
      expect(screen.queryByText(t('events.search.near.denied'))).toBeNull();
      const near = screen.getByRole('switch', { name: NEAR() });
      expect(near.props.value).toBe(true);
      expect(near).not.toBeDisabled();

      await turnNearOn();

      await waitFor(() => expect(lastQuery().get('lat')).toBe('41.3874'));
      expect(position).toHaveBeenCalledTimes(2);
    });

    it('enables the switch again when the app comes back with the permission granted', async () => {
      const listeners: ((state: AppStateStatus) => void)[] = [];
      jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
        if (type === 'change') listeners.push(listener as (state: AppStateStatus) => void);
        return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
      });
      denyLocation();
      await renderScreen();
      await turnNearOn();
      expect(await screen.findByText(t('events.search.near.denied'))).toBeTruthy();
      expect(screen.getByRole('switch', { name: NEAR() })).toBeDisabled();
      currentPermission.mockResolvedValue({
        status: 'granted',
      } as Location.LocationPermissionResponse);

      await act(async () => {
        for (const listener of listeners) listener('active');
      });

      await waitFor(() => expect(screen.getByRole('switch', { name: NEAR() })).not.toBeDisabled());
      expect(screen.queryByText(t('events.search.near.denied'))).toBeNull();
    });
  });
});

describe('Events tab: thumb of the «Near me» switch (WCAG 1.4.11)', () => {
  const { colors } = buildTheme('dia');

  it('draws the thumb with surface.glassSolid when off, which reads on the track', async () => {
    await renderScreen();

    // On iOS (jest-expo) the native switch gets thumbColor as thumbTintColor.
    expect(screen.getByRole('switch', { name: NEAR() }).props.thumbTintColor).toBe(
      colors.surface.glassSolid,
    );
  });

  it('draws the thumb with gel.text when on', async () => {
    grantLocation();
    await renderScreen();
    await screen.findByText(lunarEvent.title);

    await turnNearOn();

    await waitFor(() =>
      expect(screen.getByRole('switch', { name: NEAR() }).props.value).toBe(true),
    );
    expect(screen.getByRole('switch', { name: NEAR() }).props.thumbTintColor).toBe(colors.gel.text);
  });
});

/** Name of the star of an event: «Segueix <title>» in Catalan. */
const follow = (title: string) => t('events.subscription.follow', { title });
const ALREADY_ENDED = 'Aquest esdeveniment ja ha acabat.';

async function openMine() {
  await fireEvent.press(screen.getByRole('tab', { name: t('events.tabs.mine') }));
}

describe('Events tab: subscriptions (TG-53)', () => {
  describe('tabs All | Mine (criterion 7)', () => {
    it('opens on All, inside a named tab list', async () => {
      await renderScreen();

      expect(screen.getByLabelText(t('events.tabs.label')).props.accessibilityRole).toBe('tablist');
      expect(screen.getByRole('tab', { name: t('events.tabs.all'), selected: true })).toBeTruthy();
      expect(
        screen.getByRole('tab', { name: t('events.tabs.mine'), selected: false }),
      ).toBeTruthy();
      expect(screen.getByLabelText(CATEGORIES())).toBeTruthy();
    });

    it('shows on Mine the subscriptions and no filters', async () => {
      subscriptionsApi.mine = () => jsonResponse([lunarEvent, solarEvent]);
      await renderScreen();
      await screen.findByText(launchEvent.title);

      await openMine();

      expect(screen.getByRole('tab', { name: t('events.tabs.mine'), selected: true })).toBeTruthy();
      expect(await screen.findByText(solarEvent.title)).toBeTruthy();
      expect(screen.getByText(lunarEvent.title)).toBeTruthy();
      expect(screen.queryByText(launchEvent.title)).toBeNull();
      expect(screen.queryByLabelText(CATEGORIES())).toBeNull();
      expect(screen.queryByLabelText(t('events.search.range.label'))).toBeNull();
      expect(screen.queryByRole('switch', { name: NEAR() })).toBeNull();
    });

    // Review of the PR #138: a new list per tab unmounted the tabs, and the keyboard or the
    // screen reader lost the focus of the tab just pressed (WCAG 2.4.3, criterion 8).
    it('keeps the same tabs mounted when switching between All and Mine', async () => {
      subscriptionsApi.mine = () => jsonResponse([lunarEvent]);
      await renderScreen();
      await screen.findByText(launchEvent.title);
      const tabs = screen.getByLabelText(t('events.tabs.label'));
      const mine = screen.getByRole('tab', { name: t('events.tabs.mine') });

      await openMine();
      await screen.findByText(lunarEvent.title);

      expect(screen.getByLabelText(t('events.tabs.label'))).toBe(tabs);
      expect(screen.getByRole('tab', { name: t('events.tabs.mine'), selected: true })).toBe(mine);

      await fireEvent.press(screen.getByRole('tab', { name: t('events.tabs.all') }));
      await screen.findByText(launchEvent.title);

      expect(screen.getByLabelText(t('events.tabs.label'))).toBe(tabs);
    });
  });

  describe('the star on All (criteria 7 and 8)', () => {
    it('marks the events the user follows', async () => {
      subscriptionsApi.mine = () => jsonResponse([lunarEvent]);
      await renderScreen();

      expect(
        await screen.findByRole('button', { name: follow(lunarEvent.title), selected: true }),
      ).toBeTruthy();
      expect(
        screen.getByRole('button', { name: follow(launchEvent.title), selected: false }),
      ).toBeTruthy();
    });

    it('disables the stars while the subscriptions load, and enables them when they arrive', async () => {
      const pending = deferred();
      subscriptionsApi.mine = () => pending.promise;
      await renderScreen();

      expect(
        await screen.findByRole('button', { name: follow(launchEvent.title), disabled: true }),
      ).toBeTruthy();

      await act(async () => pending.resolve(jsonResponse([lunarEvent])));

      expect(
        await screen.findByRole('button', { name: follow(launchEvent.title), disabled: false }),
      ).toBeTruthy();
    });

    it('keeps the stars disabled when the subscriptions cannot be loaded', async () => {
      subscriptionsApi.mine = () => problemResponse(500, 'INTERNAL_ERROR');
      await renderScreen();
      await screen.findByText(launchEvent.title);

      await waitFor(() => expect(subscriptionsFetches()).toBeGreaterThanOrEqual(2));
      expect(
        screen.getByRole('button', { name: follow(launchEvent.title), disabled: true }),
      ).toBeTruthy();
    });

    // Review of the PR #138: the stars were disabled with no word of why nor a way to retry.
    it('says why the stars are disabled when the subscriptions fail, and a retry enables them', async () => {
      let failing = true;
      subscriptionsApi.mine = () =>
        failing ? problemResponse(500, 'INTERNAL_ERROR') : jsonResponse([lunarEvent]);
      await renderScreen();
      await screen.findByText(launchEvent.title);

      expect(await screen.findByText(t('events.subscription.unavailable'))).toBeTruthy();
      expect(t('events.subscription.unavailable')).not.toBe('events.subscription.unavailable');
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Alguna cosa ha anat malament. Torna-ho a provar.',
      );
      failing = false;
      await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

      expect(
        await screen.findByRole('button', { name: follow(lunarEvent.title), selected: true }),
      ).not.toBeDisabled();
      expect(screen.queryByText(t('events.subscription.unavailable'))).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('says nothing about the subscriptions while they load or once they are here', async () => {
      const pending = deferred();
      subscriptionsApi.mine = () => pending.promise;
      await renderScreen();
      await screen.findByText(launchEvent.title);

      expect(screen.queryByText(t('events.subscription.unavailable'))).toBeNull();
      await act(async () => pending.resolve(jsonResponse([])));
      expect(screen.queryByText(t('events.subscription.unavailable'))).toBeNull();
    });

    it('keeps the star a button of its own, beside the details that open the summary (TG-671)', async () => {
      await renderScreen();
      await screen.findByRole('button', { name: follow(lunarEvent.title) });

      expect(screen.getByRole('button', { name: /^Full Moon, / })).toBeTruthy();
    });

    it('marks the star at once and sends the PUT of the subscription', async () => {
      const pending = deferred();
      subscriptionsApi.subscribe = () => pending.promise;
      await renderScreen();

      await fireEvent.press(
        await screen.findByRole('button', { name: follow(launchEvent.title), disabled: false }),
      );

      // Before the API answers.
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: follow(launchEvent.title), selected: true }),
        ).toBeTruthy(),
      );
      expect(subscriptionRequests('PUT')).toEqual([`/api/events/${launchEvent.id}/subscription`]);
      await act(async () => pending.resolve(new Response(null, { status: 201 })));
    });

    it('unmarks the star and says why in the row when the event has already ended (409)', async () => {
      subscriptionsApi.subscribe = () => problemResponse(409, 'EVENT_ALREADY_ENDED');
      await renderScreen();

      await fireEvent.press(
        await screen.findByRole('button', { name: follow(launchEvent.title), disabled: false }),
      );

      expect(await screen.findByRole('alert')).toHaveTextContent(ALREADY_ENDED);
      expect(
        screen.getByRole('button', { name: follow(launchEvent.title), selected: false }),
      ).toBeTruthy();
    });

    it('clears the error when the star is pressed again', async () => {
      let calls = 0;
      subscriptionsApi.subscribe = () => {
        calls += 1;
        return calls === 1
          ? problemResponse(409, 'EVENT_ALREADY_ENDED')
          : new Promise<Response>(() => undefined);
      };
      await renderScreen();
      await fireEvent.press(
        await screen.findByRole('button', { name: follow(launchEvent.title), disabled: false }),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(ALREADY_ENDED);

      await fireEvent.press(screen.getByRole('button', { name: follow(launchEvent.title) }));

      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
      expect(calls).toBe(2);
    });
  });

  // Review of the PR #218: the row and the summary each kept their own error, so one could
  // still say the follow failed after the other one had followed the event.
  describe('one error of the star for each event, in the row and in the summary', () => {
    /** The stars of an event: the row's first, then the summary's once it is open. */
    // Only the error of the star: the summary also asks for things this file does not answer.
    const followErrors = () => screen.queryAllByText(ALREADY_ENDED);
    const stars = () => screen.getAllByRole('button', { name: follow(launchEvent.title) });

    async function openSummary() {
      await fireEvent.press(
        screen.getByRole('button', { name: new RegExp(`^${launchEvent.title}, `) }),
      );
      await waitFor(() => expect(stars()).toHaveLength(2));
    }

    it('clears the error of the row when the summary follows the event', async () => {
      let calls = 0;
      subscriptionsApi.subscribe = () => {
        calls += 1;
        return calls === 1
          ? problemResponse(409, 'EVENT_ALREADY_ENDED')
          : new Response(null, { status: 201 });
      };
      await renderScreen();
      await fireEvent.press(
        await screen.findByRole('button', { name: follow(launchEvent.title), disabled: false }),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(ALREADY_ENDED);

      await openSummary();
      await fireEvent.press(stars()[1]);

      await waitFor(() => expect(followErrors()).toHaveLength(0));
      expect(calls).toBe(2);
    });

    it('shows the error of the summary in the row too, and a new try in the row clears both', async () => {
      let calls = 0;
      subscriptionsApi.subscribe = () => {
        calls += 1;
        return calls === 1
          ? problemResponse(409, 'EVENT_ALREADY_ENDED')
          : new Promise<Response>(() => undefined);
      };
      await renderScreen();
      await screen.findByRole('button', { name: follow(launchEvent.title), disabled: false });
      await openSummary();

      await fireEvent.press(stars()[1]);

      // In the summary and in the row.
      await waitFor(() => expect(followErrors()).toHaveLength(2));

      await fireEvent.press(stars()[0]);

      await waitFor(() => expect(followErrors()).toHaveLength(0));
    });
  });

  describe('Mine: states (criterion 7)', () => {
    it('shows that the subscriptions are loading', async () => {
      subscriptionsApi.mine = () => new Promise<Response>(() => undefined);
      await renderScreen();

      await openMine();

      expect(screen.getByLabelText('Carregant esdeveniments')).toBeTruthy();
    });

    it('says so when the user follows no event', async () => {
      await renderScreen();

      await openMine();

      expect(await screen.findByText(t('events.mine.empty'))).toBeTruthy();
      expect(t('events.mine.empty')).not.toBe('events.mine.empty');
    });

    it('shows an error with a retry button that asks again', async () => {
      let failing = true;
      subscriptionsApi.mine = () =>
        failing ? problemResponse(500, 'INTERNAL_ERROR') : jsonResponse([lunarEvent]);
      await renderScreen();
      await openMine();

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Alguna cosa ha anat malament. Torna-ho a provar.',
      );
      failing = false;
      await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

      expect(await screen.findByText(lunarEvent.title)).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  describe('Mine: unsubscribing (criterion 7)', () => {
    it('takes the row away at once and sends the DELETE of the subscription', async () => {
      const pending = deferred();
      subscriptionsApi.mine = () => jsonResponse([lunarEvent, solarEvent]);
      subscriptionsApi.unsubscribe = () => pending.promise;
      await renderScreen();
      await openMine();

      await fireEvent.press(
        await screen.findByRole('button', { name: follow(lunarEvent.title), selected: true }),
      );

      // Before the API answers.
      await waitFor(() => expect(screen.queryByText(lunarEvent.title)).toBeNull());
      expect(screen.getByText(solarEvent.title)).toBeTruthy();
      expect(subscriptionRequests('DELETE')).toEqual([`/api/events/${lunarEvent.id}/subscription`]);
      subscriptionsApi.mine = () => jsonResponse([solarEvent]);
      await act(async () => pending.resolve(new Response(null, { status: 204 })));
      expect(screen.queryByText(lunarEvent.title)).toBeNull();
    });

    it('brings the row back with the error when unsubscribing fails', async () => {
      subscriptionsApi.mine = () => jsonResponse([lunarEvent, solarEvent]);
      subscriptionsApi.unsubscribe = () => problemResponse(500, 'INTERNAL_ERROR');
      await renderScreen();
      await openMine();

      await fireEvent.press(
        await screen.findByRole('button', { name: follow(lunarEvent.title), selected: true }),
      );

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Alguna cosa ha anat malament. Torna-ho a provar.',
      );
      expect(
        screen.getByRole('button', { name: follow(lunarEvent.title), selected: true }),
      ).toBeTruthy();
      expect(screen.getByText(lunarEvent.title)).toBeTruthy();
    });
  });
});

/** The details of the row of the full moon: the button that opens its summary. */
function fullMoonRow() {
  return screen.getByRole('button', { name: /^Full Moon, Lluna, / });
}

// Under Jest a Modal that is not visible renders nothing: a closed sheet is not in the tree.
describe('Events tab: summary of an event from the list (TG-671)', () => {
  it('opens the summary of the event when its row is pressed on All (phones: a modal sheet)', async () => {
    await renderScreen();
    await screen.findByText(lunarEvent.title);

    expect(screen.queryByTestId('event-sheet')).toBeNull();
    await fireEvent.press(fullMoonRow());

    expect(screen.getByTestId('event-sheet').props.visible).toBe(true);
    expect(screen.getByRole('header', { name: lunarEvent.title })).toBeTruthy();
    expect(screen.queryByTestId('event-sheet-side')).toBeNull();
  });

  it('opens the summary of the event when its row is pressed on Mine', async () => {
    subscriptionsApi.mine = () => jsonResponse([solarEvent]);
    await renderScreen();
    await screen.findByText(launchEvent.title);
    await openMine();
    await screen.findByText(solarEvent.title);

    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(`^${solarEvent.title}, `) }),
    );

    expect(screen.getByTestId('event-sheet').props.visible).toBe(true);
    expect(screen.getByRole('header', { name: solarEvent.title })).toBeTruthy();
  });

  it('does not open the summary when the star is pressed', async () => {
    await renderScreen();
    const star = await screen.findByRole('button', {
      name: follow(lunarEvent.title),
      disabled: false,
    });

    await fireEvent.press(star);

    expect(screen.queryByTestId('event-sheet')).toBeNull();
  });

  it('goes back to the list with its filters as they were when the summary is closed', async () => {
    await renderScreen();
    await screen.findByText(lunarEvent.title);
    await fireEvent.press(screen.getByRole('checkbox', { name: t('events.category.lunar') }));
    await waitFor(() => expect(lastQuery().get('category')).toBe('lunar'));
    const list = screen.getByLabelText(CATEGORIES());

    await fireEvent.press(fullMoonRow());
    await fireEvent.press(screen.getByRole('button', { name: t('events.sheet.close') }));

    expect(screen.queryByTestId('event-sheet')).toBeNull();
    expect(
      screen.getByRole('checkbox', { name: t('events.category.lunar'), checked: true }),
    ).toBeTruthy();
    // The same filters, not new ones: the list was not mounted again.
    expect(screen.getByLabelText(CATEGORIES())).toBe(list);
  });

  it('hides the sheet while another screen is on top, as on the map', async () => {
    const view = await renderScreen();
    await screen.findByText(lunarEvent.title);
    await fireEvent.press(fullMoonRow());

    mockFocused = false;
    await view.rerender(
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <QueryClientProvider client={client}>
          <EventSearchFiltersProvider>
            <EventsScreen />
          </EventSearchFiltersProvider>
        </QueryClientProvider>
      </SafeAreaProvider>,
    );

    expect(screen.queryByTestId('event-sheet')).toBeNull();
  });

  it('opens the outings of the event from its summary', async () => {
    await renderScreen();
    await screen.findByText(lunarEvent.title);
    await fireEvent.press(fullMoonRow());

    await fireEvent.press(screen.getByRole('button', { name: t('events.sheet.outings') }));

    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/outings',
      params: { eventId: lunarEvent.id },
    });
  });

  // Review of TG-671: the tab stays mounted under other screens, and a side panel left mounted
  // would take their Escape (web) and back button (Android).
  it('on wide screens unmounts the side panel while another screen is on top, and shows it again on coming back', async () => {
    mockWide = true;
    const tree = () => (
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <BottomTabBarHeightContext.Provider value={0}>
          <QueryClientProvider client={client}>
            <EventSearchFiltersProvider>
              <EventsScreen />
            </EventSearchFiltersProvider>
          </QueryClientProvider>
        </BottomTabBarHeightContext.Provider>
      </SafeAreaProvider>
    );
    const view = await renderScreen();
    await screen.findByText(lunarEvent.title);
    await fireEvent.press(fullMoonRow());

    mockFocused = false;
    await view.rerender(tree());
    expect(screen.queryByTestId('event-sheet-side')).toBeNull();

    mockFocused = true;
    await view.rerender(tree());
    expect(screen.getByTestId('event-sheet-side')).toBeTruthy();
    expect(screen.getByRole('header', { name: lunarEvent.title })).toBeTruthy();
  });

  it('on wide screens opens the summary beside the list, which stays mounted', async () => {
    mockWide = true;
    await renderScreen();
    await screen.findByText(lunarEvent.title);
    const tabs = screen.getByLabelText(t('events.tabs.label'));

    expect(screen.queryByTestId('event-sheet-side')).toBeNull();
    await fireEvent.press(fullMoonRow());

    expect(screen.getByTestId('event-sheet-side')).toBeTruthy();
    expect(screen.queryByTestId('event-sheet')).toBeNull();
    expect(screen.getByRole('header', { name: lunarEvent.title })).toBeTruthy();
    expect(screen.getByLabelText(t('events.tabs.label'))).toBe(tabs);

    await fireEvent.press(screen.getByRole('button', { name: t('events.sheet.close') }));

    expect(screen.queryByTestId('event-sheet-side')).toBeNull();
    expect(screen.getByLabelText(t('events.tabs.label'))).toBe(tabs);
  });

  it('on wide screens keeps the list opened summary full-height, scrollable, focused and closable (TG-866)', async () => {
    mockWide = true;
    const sendFocus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation();
    await renderScreen();
    await screen.findByText(lunarEvent.title);
    await fireEvent.press(fullMoonRow());

    const panel = screen.getByTestId('event-sheet-side');
    expect(StyleSheet.flatten(panel.parent!.props.style)).toMatchObject({
      flex: 1,
      flexDirection: 'row',
    });
    const scroll = screen
      .root!.queryAll((node) => node.type === 'RCTScrollView')
      .find((node) => {
        let ancestor = node.parent;
        while (ancestor && ancestor !== panel) ancestor = ancestor.parent;
        return ancestor === panel;
      });
    expect(scroll).toBeDefined();
    expect(StyleSheet.flatten(scroll!.props.style)).toMatchObject({ flex: 1 });
    expect(StyleSheet.flatten(scroll!.props.style).maxHeight).toBeUndefined();
    expect(sendFocus).toHaveBeenCalledWith(expect.anything(), 'focus');
    expect(screen.getByRole('button', { name: t('events.sheet.outings') })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: t('events.sheet.close') }));

    expect(screen.queryByTestId('event-sheet-side')).toBeNull();
  });
});

/** The scroll view of the list: the host that holds the title and the tabs. */
function listOf() {
  let node = screen.getByLabelText(t('events.tabs.label')).parent;
  while (node && node.type !== 'RCTScrollView') node = node.parent;
  return node!;
}

// Layout of the screen (review of the mutants of the PR #211).
describe('Events tab: layout with the summary (TG-671)', () => {
  it('fills the screen with the list, in a column on phones', async () => {
    await renderScreen();
    await screen.findByText(lunarEvent.title);

    const container = listOf().parent!;
    expect(StyleSheet.flatten(container.props.style)).toMatchObject({ flex: 1 });
    expect(StyleSheet.flatten(container.props.style).flexDirection).toBeUndefined();
    expect(listOf().props.showsVerticalScrollIndicator).toBe(false);
  });

  it('puts the list and the side panel in a row on wide screens', async () => {
    mockWide = true;
    await renderScreen();
    await screen.findByText(lunarEvent.title);

    expect(StyleSheet.flatten(listOf().parent!.props.style)).toMatchObject({
      flex: 1,
      flexDirection: 'row',
    });
  });

  it('keeps the side panel above the floating tab bar, whose height has the bottom safe area', async () => {
    mockWide = true;
    await render(
      <SafeAreaProvider
        initialMetrics={{ ...SAFE_AREA, insets: { top: 0, left: 0, right: 0, bottom: 20 } }}
      >
        <BottomTabBarHeightContext.Provider value={80}>
          <QueryClientProvider client={client}>
            <EventSearchFiltersProvider>
              <EventsScreen />
            </EventSearchFiltersProvider>
          </QueryClientProvider>
        </BottomTabBarHeightContext.Provider>
      </SafeAreaProvider>,
    );
    await screen.findByText(lunarEvent.title);
    await fireEvent.press(fullMoonRow());

    const panel = StyleSheet.flatten(screen.getByTestId('event-sheet-side').props.style);
    expect(panel.paddingBottom).toBe(20 + spacing.md + Math.max(0, 80 - 20));
  });
});

describe('My events: updated on (TG-66, review de la PR #272)', () => {
  afterEach(async () => {
    await setConnection(true);
  });

  it('says offline when the followed events were read', async () => {
    const clock = freezeUpdatedAt();
    await renderScreen();
    await fireEvent.press(screen.getByRole('tab', { name: i18n.t('events.tabs.mine') }));
    await waitFor(() => expect(Date.now).toHaveBeenCalled());
    await act(async () => undefined);
    clock.mockRestore();

    await setConnection(false);

    expect(screen.getByText(updatedAtText())).toBeOnTheScreen();
  });
});

describe('Events list: updated on (TG-66 #793, PR 5b)', () => {
  afterEach(async () => {
    await setConnection(true);
  });

  it('says offline when the data on screen was read', async () => {
    const clock = freezeUpdatedAt();
    await renderScreen();
    await screen.findByText(lunarEvent.title);
    clock.mockRestore();

    await setConnection(false);

    expect(screen.getByText(updatedAtText())).toBeOnTheScreen();
  });
});
