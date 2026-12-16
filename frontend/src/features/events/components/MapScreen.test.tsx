import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { AccessibilityInfo, Platform, StyleSheet, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { launchEvent, lunarEvent, meteorShowerEvent } from '../../../../__mocks__/events';
import { myOuting, otherOuting, outingPage } from '../../../../__mocks__/outings';
import { pendingResponses } from '../../../../__mocks__/pendingResponses';
import { freezeUpdatedAt, setConnection, updatedAtText } from '../../../../__mocks__/updatedAt';
import MapScreen from '../../../app/(app)/map';
import i18n from '../../../shared/i18n';
import { touch } from '../../../shared/theme';
import { eventKeys } from '../hooks/useEvents';
import { buildLeafletHtml } from './leafletHtml';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import { outingKeys } from '../../outings/hooks/useOutings';
import { describeOuting } from '../../outings/formatOuting';
import { EventSearchFiltersProvider, useEventSearchFilters } from '../EventSearchFiltersContext';

const mockRouter = {
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
  push: jest.fn(),
  replace: jest.fn(),
  setParams: jest.fn(),
};
const mockNavigation = { setParams: jest.fn() };

// Whether the map is the screen on top (TG-352): a test sets it to false as if another screen
// had been pushed over it, since the router is a mock here.
let mockFocused = true;
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useNavigation: () => mockNavigation,
  useIsFocused: () => mockFocused,
  // TG-75: the map reads ?eventId (a reminder tap); here the screen is opened without it.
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

// Phone layout unless a test asks for a wide screen.
let mockWide = false;
jest.mock('../useIsWide', () => ({ useIsWide: () => mockWide }));

// The native WebView does not run under Jest: a plain View keeps its props for the assertions.
jest.mock('react-native-webview', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { WebView: (props: object) => createElement(View, props) };
});

jest.mock('./leafletHtml', () => {
  const actual = jest.requireActual<typeof import('./leafletHtml')>('./leafletHtml');
  return { ...actual, buildLeafletHtml: jest.fn(actual.buildLeafletHtml) };
});

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getCurrentPositionAsync: jest.fn(async () => ({
    coords: { latitude: 41.3874, longitude: 2.1686 },
    timestamp: 0,
  })),
  getForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const MAP_LABEL = 'Mapa dels esdeveniments amb ubicació';
const SECOND_LAUNCH = {
  ...launchEvent,
  id: '01a19288-a3f6-7576-a37b-8926ca81b8ff',
  title: 'Second launch',
  starts_at: '2026-12-20T21:15:00Z',
  ends_at: '2026-12-20T23:45:00Z',
  location: { latitude: 40.7128, longitude: -74.006 },
};

let client: QueryClient;
const pending = pendingResponses();

/** The host view that holds the top bar and the controls: the column of the screen. */
function columnOf(bar: ReturnType<typeof screen.getByTestId>) {
  let node = bar.parent;
  while (node && !(typeof node.type === 'string' && within(node).queryByTestId('map-controls'))) {
    node = node.parent;
  }
  return node!;
}

function urlOf(input: RequestInfo | URL): URL {
  if (typeof input === 'string') return new URL(input);
  return input instanceof URL ? input : new URL(input.url);
}

type Route = () => Response | Promise<Response>;

/** By default: the Leonids are active, and a launch and the full moon are upcoming. */
function mockEventsApi(
  routes: {
    active?: Route;
    upcoming?: Route;
    search?: Route;
    subscriptions?: Route;
    outings?: Route;
  } = {},
): jest.SpyInstance {
  const active = routes.active ?? (() => jsonResponse([meteorShowerEvent]));
  const upcoming = routes.upcoming ?? (() => jsonResponse([launchEvent, lunarEvent]));
  const search =
    routes.search ?? (() => jsonResponse([meteorShowerEvent, launchEvent, lunarEvent]));
  const subscriptions = routes.subscriptions ?? (() => jsonResponse([]));
  const outings = routes.outings ?? (() => jsonResponse(outingPage([])));
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = urlOf(input);
    const { pathname } = url;
    if (pathname === '/api/events/active') return active();
    if (pathname === '/api/events/upcoming') return upcoming();
    if (pathname === '/api/events') return search();
    if (pathname === '/api/me/subscriptions') return subscriptions();
    if (pathname === '/api/outings') return outings();
    if (/^\/api\/events\/[^/]+\/subscription$/.test(pathname)) {
      const method =
        typeof input === 'object' && 'method' in input ? input.method : (init?.method ?? 'GET');
      return new Response(null, { status: method === 'DELETE' ? 204 : 201 });
    }
    throw new Error(`unexpected request to ${pathname}`);
  });
}

function searchUrls(spy: jest.SpyInstance): URL[] {
  return spy.mock.calls
    .map(([input]) => urlOf(input))
    .filter((url) => url.pathname === '/api/events');
}

/** The alerts of the status over the map, not the warning in the controls (TG-646). */
function queryStatusAlerts() {
  const inControls = within(screen.getByTestId('map-controls')).queryAllByRole('alert');
  return screen.queryAllByRole('alert').filter((alert) => !inControls.includes(alert));
}

async function findStatusAlert() {
  await waitFor(() => expect(queryStatusAlerts()).toHaveLength(1));
  return queryStatusAlerts()[0];
}

function screenTree() {
  return (
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>
        <EventSearchFiltersProvider>
          <MapScreen />
          <SharedFiltersSnapshot />
        </EventSearchFiltersProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

function SharedFiltersSnapshot() {
  const filters = useEventSearchFilters();
  return (
    <Text testID="shared-map-filter-state">
      {`${filters.categories.join(',')}|${filters.range}|${filters.nearOn}`}
    </Text>
  );
}

async function renderScreen() {
  return render(screenTree());
}

/** As the router would: the map loses the focus to the screen pushed over it, or gets it back. */
async function setFocused(view: Awaited<ReturnType<typeof renderScreen>>, focused: boolean) {
  mockFocused = focused;
  await view.rerender(screenTree());
}

/** Waits until the page of the map satisfies `ready` and returns it. */
async function waitForMapHtml(ready: (html: string) => boolean): Promise<string> {
  let html = '';
  await waitFor(() => {
    html = screen.getByLabelText(MAP_LABEL).props.source.html;
    expect(ready(html)).toBe(true);
  });
  return html;
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  mockRouter.canGoBack.mockReturnValue(true);
  mockWide = false;
  mockFocused = true;
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  mockEventsApi();
});

afterEach(async () => {
  await pending.release();
  client.clear();
  await clearTokens();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('Events map screen', () => {
  it('uses shared category, date and nearby filter state', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));
    await fireEvent.press(screen.getByRole('checkbox', { name: i18n.t('events.category.solar') }));
    await fireEvent.press(screen.getByRole('radio', { name: i18n.t('events.search.range.days7') }));
    await fireEvent(
      screen.getByRole('switch', { name: i18n.t('events.search.near.label') }),
      'valueChange',
      true,
    );

    expect(screen.getByTestId('shared-map-filter-state')).toHaveTextContent('solar|7|true');
  });

  it('has a screen title', async () => {
    await renderScreen();

    expect(screen.getByRole('header', { name: "Mapa d'esdeveniments" })).toBeTruthy();
  });

  // TG-728: the list of the events is in the Agenda; the map is the only view of the screen.
  it('shows only the map: no Map | List switch and no list', async () => {
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));

    expect(screen.getByLabelText(MAP_LABEL)).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toEqual([]);
  });

  it('gives the whole view to the map', async () => {
    await renderScreen();

    expect(screen.getByTestId('map-area')).toHaveStyle({ flex: 1 });
  });

  it('puts on the map only the events that have a location (criterion 4)', async () => {
    await renderScreen();

    const html = await waitForMapHtml((page) => page.includes(launchEvent.id));
    expect(html).not.toContain(lunarEvent.id);
    expect(html).not.toContain(meteorShowerEvent.id);
  });

  it('shows all the events by default (criterion 2)', async () => {
    await renderScreen();

    expect(screen.getByRole('radio', { name: 'Tots', checked: true })).toBeTruthy();
  });

  it('TG-867 only requests filtered results after an advanced filter is applied', async () => {
    jest.restoreAllMocks();
    const spy = mockEventsApi();
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));

    expect(searchUrls(spy)).toHaveLength(0);
  });

  it('TG-867 keeps advanced filters collapsed and exposes their expanded state', async () => {
    await renderScreen();

    const toggle = screen.getByRole('button', { name: i18n.t('events.search.mapFilters') });
    expect(toggle.props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.queryByRole('group', { name: i18n.t('events.search.categories') })).toBeNull();

    await fireEvent.press(toggle);

    const expandedToggle = screen.getByRole('button', {
      name: i18n.t('events.search.mapFilters'),
    });
    expect(expandedToggle.props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByLabelText(i18n.t('events.search.categories')).props.accessibilityRole).toBe(
      'group',
    );
    expect(screen.getByLabelText(i18n.t('events.search.range.label')).props.accessibilityRole).toBe(
      'radiogroup',
    );
    expect(
      screen.getByRole('switch', { name: i18n.t('events.search.near.label') }).props.value,
    ).toBe(false);
    expect(screen.getByRole('switch', { name: i18n.t('events.search.favorites') })).toBeTruthy();
  });

  it('TG-867 exposes every category and date range in responsive filter rows', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));

    expect(screen.getByText(i18n.t('events.search.mapFilters'))).toBeTruthy();
    expect(screen.getByText(i18n.t('events.search.categories'))).toBeTruthy();
    expect(screen.getByText(i18n.t('events.search.range.label'))).toBeTruthy();
    for (const category of ['lunar', 'solar', 'meteor_shower', 'launch']) {
      expect(
        screen.getByRole('checkbox', { name: i18n.t(`events.category.${category}`) }),
      ).toBeTruthy();
    }
    for (const range of ['days7', 'days30', 'days90']) {
      expect(
        screen.getByRole('radio', { name: i18n.t(`events.search.range.${range}`) }),
      ).toBeTruthy();
    }

    const group = screen.getByLabelText(i18n.t('events.search.categories'));
    const rows = group.children.filter((child) => typeof child !== 'string');
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => StyleSheet.flatten(row.props.style).flexDirection)).toEqual([
      'row',
      'row',
    ]);

    const categoryFlex = ['lunar', 'solar', 'meteor_shower', 'launch'].map((category) => {
      let node = screen.getByRole('checkbox', {
        name: i18n.t(`events.category.${category}`),
      });
      while (node !== group) {
        const flex = StyleSheet.flatten(node.props.style)?.flex;
        if (flex !== undefined) return flex;
        if (!node.parent) break;
        node = node.parent;
      }
      return null;
    });
    expect(categoryFlex).toEqual([1, 1, 1, 1]);
  });

  it.each([
    { days: 7, label: 'days7' },
    { days: 30, label: 'days30' },
    { days: 90, label: 'days90' },
  ])('TG-867 applies the exact $days-day map range', async ({ days, label }) => {
    jest.restoreAllMocks();
    const spy = mockEventsApi({ search: () => jsonResponse([launchEvent]) });
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));
    await fireEvent.press(screen.getByRole('checkbox', { name: i18n.t('events.category.launch') }));
    await fireEvent.press(
      screen.getByRole('radio', { name: i18n.t(`events.search.range.${label}`) }),
    );

    const from = new Date().toISOString().slice(0, 10);
    const to = new Date(`${from}T00:00:00Z`);
    to.setUTCDate(to.getUTCDate() + days);
    await waitFor(() => {
      const requests = searchUrls(spy);
      expect(requests.length).toBeGreaterThan(0);
      const query = requests[requests.length - 1].searchParams;
      expect(query.get('from')).toBe(from);
      expect(query.get('to')).toBe(to.toISOString().slice(0, 10));
    });
  });

  it('TG-867 gives both map switches the minimum touch target', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));

    const expectedHitSlop = Math.ceil((touch.min - 31) / 2);
    for (const label of ['events.search.near.label', 'events.search.favorites']) {
      expect(screen.getByRole('switch', { name: i18n.t(label) }).props.hitSlop).toEqual({
        top: expectedHitSlop,
        bottom: expectedHitSlop,
      });
    }
  });

  it('TG-867 combines category, date, distance and Favorites on the map', async () => {
    jest.restoreAllMocks();
    const spy = mockEventsApi({
      search: () => jsonResponse([launchEvent, SECOND_LAUNCH]),
      subscriptions: () => jsonResponse([launchEvent]),
      outings: () => jsonResponse(outingPage([myOuting])),
    });
    await renderScreen();
    await waitForMapHtml((html) => html.includes(launchEvent.id));

    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));
    await fireEvent.press(screen.getByRole('checkbox', { name: i18n.t('events.category.launch') }));
    await fireEvent.press(screen.getByRole('radio', { name: i18n.t('events.search.range.days7') }));
    await fireEvent(
      screen.getByRole('switch', { name: i18n.t('events.search.near.label') }),
      'valueChange',
      true,
    );
    await fireEvent.press(
      screen.getByRole('button', { name: i18n.t('events.search.near.useLocation') }),
    );

    await waitFor(() => {
      const requests = searchUrls(spy);
      expect(requests.length).toBeGreaterThan(0);
      const query = requests[requests.length - 1].searchParams;
      expect(query.getAll('category')).toEqual(['launch']);
      expect(query.get('from')).toBe(new Date().toISOString().slice(0, 10));
      const to = new Date();
      to.setUTCDate(to.getUTCDate() + 7);
      expect(query.get('to')).toBe(to.toISOString().slice(0, 10));
      expect(query.get('lat')).toBe('41.3874');
      expect(query.get('lon')).toBe('2.1686');
    });

    await fireEvent(
      screen.getByRole('switch', { name: i18n.t('events.search.favorites') }),
      'valueChange',
      true,
    );

    const html = await waitForMapHtml(
      (page) =>
        page.includes(launchEvent.id) &&
        !page.includes(SECOND_LAUNCH.id) &&
        !page.includes(myOuting.id),
    );
    expect(html).toContain(launchEvent.id);
  });

  it('TG-867 filters advanced-search results by Active and Upcoming', async () => {
    const today = new Date();
    const todayString = today.toISOString().slice(0, 10);
    const tomorrow = new Date(`${todayString}T00:00:00Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const tomorrowString = tomorrow.toISOString().slice(0, 10);
    const activeEvent = {
      ...launchEvent,
      id: '01a19288-a3f6-7576-a37b-8929dd7f4101',
      starts_at: `${todayString}T00:00:00Z`,
      ends_at: `${todayString}T23:59:59Z`,
    };
    const upcomingEvent = {
      ...launchEvent,
      id: '01a19288-a3f6-7576-a37b-8929dd7f4102',
      starts_at: `${tomorrowString}T00:00:00Z`,
      ends_at: `${tomorrowString}T23:59:59Z`,
    };
    jest.restoreAllMocks();
    mockEventsApi({ search: () => jsonResponse([activeEvent, upcomingEvent]) });
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));
    await fireEvent.press(screen.getByRole('radio', { name: i18n.t('events.search.range.days7') }));
    await waitForMapHtml(
      (html) => html.includes(activeEvent.id) && html.includes(upcomingEvent.id),
    );

    await fireEvent.press(screen.getByRole('radio', { name: 'Actius' }));
    expect(
      await waitForMapHtml(
        (html) => html.includes(activeEvent.id) && !html.includes(upcomingEvent.id),
      ),
    ).toContain(activeEvent.id);

    await fireEvent.press(screen.getByRole('radio', { name: 'Futurs' }));
    expect(
      await waitForMapHtml(
        (html) => html.includes(upcomingEvent.id) && !html.includes(activeEvent.id),
      ),
    ).toContain(upcomingEvent.id);
  });

  it('TG-867 hides previous search results while new filters load', async () => {
    jest.restoreAllMocks();
    let searchCalls = 0;
    mockEventsApi({
      search: () => {
        searchCalls += 1;
        return searchCalls === 1 ? jsonResponse([launchEvent]) : pending.neverAnswered();
      },
    });
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));
    await fireEvent.press(screen.getByRole('checkbox', { name: i18n.t('events.category.launch') }));
    await waitForMapHtml((html) => html.includes(launchEvent.id));

    await fireEvent.press(screen.getByRole('checkbox', { name: i18n.t('events.category.solar') }));

    expect(await screen.findByLabelText(i18n.t('events.loading'))).toBeTruthy();
    expect(await waitForMapHtml((html) => !html.includes(launchEvent.id))).not.toContain(
      launchEvent.id,
    );
    expect(searchCalls).toBe(2);
  });

  it('TG-867 searches by location alone and does not request permission when Near me is turned off', async () => {
    jest.restoreAllMocks();
    const spy = mockEventsApi();
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));
    const near = screen.getByRole('switch', { name: i18n.t('events.search.near.label') });

    await fireEvent(near, 'valueChange', true);
    await fireEvent.press(
      screen.getByRole('button', { name: i18n.t('events.search.near.useLocation') }),
    );
    await waitFor(() => {
      const requests = searchUrls(spy);
      expect(requests.length).toBeGreaterThan(0);
      expect(requests[requests.length - 1].searchParams.get('lat')).toBe('41.3874');
      expect(requests[requests.length - 1].searchParams.get('lon')).toBe('2.1686');
    });
    expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);

    await fireEvent(near, 'valueChange', false);

    expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it('TG-867 explains a pending location request and announces it on iOS', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValueOnce({
      status: 'granted',
    } as Location.LocationPermissionResponse);
    jest.mocked(Location.getCurrentPositionAsync).mockReturnValueOnce(new Promise(() => undefined));
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));

    await fireEvent(
      screen.getByRole('switch', { name: i18n.t('events.search.near.label') }),
      'valueChange',
      true,
    );
    await fireEvent.press(
      screen.getByRole('button', { name: i18n.t('events.search.near.useLocation') }),
    );

    expect(await screen.findByText(i18n.t('events.search.near.locating'))).toBeTruthy();
    expect(
      screen.getByRole('switch', { name: i18n.t('events.search.near.label') }).props.value,
    ).toBe(true);
    await waitFor(() =>
      expect(announce).toHaveBeenCalledWith(i18n.t('events.search.near.locating')),
    );
  });

  it('TG-867 disables Near me and announces when location permission is denied', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValueOnce({
      status: 'denied',
    } as Location.LocationPermissionResponse);
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));
    await fireEvent(
      screen.getByRole('switch', { name: i18n.t('events.search.near.label') }),
      'valueChange',
      true,
    );
    await fireEvent.press(
      screen.getByRole('button', { name: i18n.t('events.search.near.useLocation') }),
    );

    expect(await screen.findByText(i18n.t('events.search.near.denied'))).toBeTruthy();
    expect(
      screen.getByRole('switch', { name: i18n.t('events.search.near.label') }).props,
    ).toMatchObject({ disabled: true, value: false });
    await waitFor(() => expect(announce).toHaveBeenCalledWith(i18n.t('events.search.near.denied')));
  });

  it('TG-867 explains and announces when the location is unavailable', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValueOnce({
      status: 'granted',
    } as Location.LocationPermissionResponse);
    jest
      .mocked(Location.getCurrentPositionAsync)
      .mockRejectedValueOnce(new Error('Location services are disabled'));
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));
    await fireEvent(
      screen.getByRole('switch', { name: i18n.t('events.search.near.label') }),
      'valueChange',
      true,
    );
    await fireEvent.press(
      screen.getByRole('button', { name: i18n.t('events.search.near.useLocation') }),
    );

    expect(await screen.findByText(i18n.t('events.search.near.unavailable'))).toBeTruthy();
    expect(
      screen.getByRole('switch', { name: i18n.t('events.search.near.label') }).props,
    ).toMatchObject({ disabled: false, value: true });
    await waitFor(() =>
      expect(announce).toHaveBeenCalledWith(i18n.t('events.search.near.unavailable')),
    );
  });

  it('TG-867 reports and retries a failed filtered search', async () => {
    jest.restoreAllMocks();
    let searchCalls = 0;
    mockEventsApi({
      search: () => {
        searchCalls += 1;
        return searchCalls < 3
          ? problemResponse(500, 'INTERNAL_ERROR')
          : jsonResponse([launchEvent]);
      },
    });
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));
    await fireEvent.press(screen.getByRole('checkbox', { name: i18n.t('events.category.launch') }));

    await findStatusAlert();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.retry') }));

    await waitForMapHtml((page) => page.includes(launchEvent.id));
    expect(searchCalls).toBe(3);
  });

  it('TG-867 opens the summary of events returned by the extended date filter', async () => {
    jest.restoreAllMocks();
    mockEventsApi({
      active: () => jsonResponse([]),
      upcoming: () => jsonResponse([]),
      search: () => jsonResponse([SECOND_LAUNCH]),
    });
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));
    await fireEvent.press(
      screen.getByRole('radio', { name: i18n.t('events.search.range.days90') }),
    );
    await waitForMapHtml((page) => page.includes(SECOND_LAUNCH.id));

    await act(() =>
      screen
        .getByLabelText(MAP_LABEL)
        .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: SECOND_LAUNCH.id }) } }),
    );

    expect(screen.getByRole('header', { name: SECOND_LAUNCH.title })).toBeTruthy();
  });

  it('TG-867 shows the filtered empty state when Favorites has no matching events', async () => {
    jest.restoreAllMocks();
    mockEventsApi({ subscriptions: () => jsonResponse([]) });
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));
    await fireEvent(
      screen.getByRole('switch', { name: i18n.t('events.search.favorites') }),
      'valueChange',
      true,
    );

    expect(await screen.findByText(i18n.t('events.search.empty'))).toBeTruthy();
  });

  it('TG-867 keeps Favorites unavailable while subscriptions are loading', async () => {
    jest.restoreAllMocks();
    mockEventsApi({ subscriptions: () => new Promise<Response>(() => undefined) });
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));

    expect(
      screen.getByRole('switch', { name: i18n.t('events.search.favorites') }).props.disabled,
    ).toBe(true);
  });

  it('TG-867 shows a retryable notice when subscriptions fail', async () => {
    jest.restoreAllMocks();
    mockEventsApi({ subscriptions: () => problemResponse(500, 'INTERNAL_ERROR') });
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));

    expect(await screen.findByText(i18n.t('events.subscription.unavailable'))).toBeTruthy();
    expect(
      screen.getByRole('button', { name: i18n.t('events.retry') }).props.accessibilityHint,
    ).toBe(i18n.t('events.retryHint'));
  });

  it('TG-867 announces subscription errors on iOS when the advanced panel is open', async () => {
    jest.restoreAllMocks();
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    mockEventsApi({ subscriptions: () => problemResponse(500, 'INTERNAL_ERROR') });
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));

    const subscriptionAlert = await screen.findByRole('alert');
    await waitFor(() => expect(announce).toHaveBeenCalledWith(subscriptionAlert.props.children));
  });

  it('TG-867 retries subscriptions and enables Favorites after they load', async () => {
    jest.restoreAllMocks();
    let subscriptionCalls = 0;
    mockEventsApi({
      subscriptions: () => {
        subscriptionCalls += 1;
        return subscriptionCalls < 3
          ? problemResponse(500, 'INTERNAL_ERROR')
          : jsonResponse([launchEvent]);
      },
    });
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));
    expect(await screen.findByText(i18n.t('events.subscription.unavailable'))).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.retry') }));

    await waitFor(() => {
      expect(subscriptionCalls).toBe(3);
      expect(
        screen.getByRole('switch', { name: i18n.t('events.search.favorites') }).props.disabled,
      ).toBe(false);
    });
    expect(screen.queryByText(i18n.t('events.subscription.unavailable'))).toBeNull();
  });

  it('shows only the active events with the Active filter (criterion 2)', async () => {
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));

    await fireEvent.press(screen.getByRole('radio', { name: 'Actius' }));

    // The launch is upcoming: it leaves the map.
    await waitForMapHtml((page) => !page.includes(launchEvent.id));
  });

  it('shows only the upcoming events with the Upcoming filter (criterion 2)', async () => {
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));
    await fireEvent.press(screen.getByRole('radio', { name: 'Actius' }));
    await waitForMapHtml((page) => !page.includes(launchEvent.id));

    await fireEvent.press(screen.getByRole('radio', { name: 'Futurs' }));

    // The launch is upcoming: it is back on the map.
    await waitForMapHtml((page) => page.includes(launchEvent.id));
  });

  it('opens the summary of the marker the user taps (criterion 3)', async () => {
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));

    await act(() =>
      screen
        .getByLabelText(MAP_LABEL)
        .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: launchEvent.id }) } }),
    );

    expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();
    expect(screen.getByText('Inici')).toBeTruthy();
  });

  it('TG-867 does not rebuild the Leaflet page when a marker opens its summary', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.search.mapFilters') }));
    await fireEvent.press(screen.getByRole('checkbox', { name: i18n.t('events.category.launch') }));
    await waitForMapHtml((page) => page.includes(launchEvent.id));
    const buildHtml = jest.mocked(buildLeafletHtml);
    buildHtml.mockClear();

    await act(() =>
      screen
        .getByLabelText(MAP_LABEL)
        .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: launchEvent.id }) } }),
    );

    expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();
    expect(buildHtml).not.toHaveBeenCalled();
  });

  it('TG-867 resolves the selected event from refreshed data by id', async () => {
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));
    await act(() =>
      screen
        .getByLabelText(MAP_LABEL)
        .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: launchEvent.id }) } }),
    );
    expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();

    await act(() => {
      client.setQueryData(eventKeys.upcoming(30), [{ ...launchEvent, title: 'Updated launch' }]);
    });

    expect(await screen.findByRole('header', { name: 'Updated launch' })).toBeTruthy();
  });

  it('TG-867 resolves the selected outing from refreshed data by id', async () => {
    jest.restoreAllMocks();
    mockEventsApi({ outings: () => jsonResponse(outingPage([myOuting])) });
    await renderScreen();
    await waitForMapHtml((page) => page.includes(myOuting.id));
    await act(() =>
      screen
        .getByLabelText(MAP_LABEL)
        .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: myOuting.id }) } }),
    );
    expect(screen.getByRole('header', { name: myOuting.title })).toBeTruthy();

    await act(() => {
      client.setQueryData(outingKeys.list({}), {
        pages: [outingPage([{ ...myOuting, title: 'Updated outing' }])],
        pageParams: [undefined],
      });
    });

    expect(await screen.findByRole('header', { name: 'Updated outing' })).toBeTruthy();
  });

  it('opens the outings of the event from its summary (TG-629)', async () => {
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));
    await act(() =>
      screen
        .getByLabelText(MAP_LABEL)
        .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: launchEvent.id }) } }),
    );

    await fireEvent.press(screen.getByRole('button', { name: "Sortides d'aquest esdeveniment" }));

    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/outings',
      params: { eventId: launchEvent.id },
    });
  });

  it('opens the meeting points of the event from its summary (TG-352, criterion 4)', async () => {
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));
    await act(() =>
      screen
        .getByLabelText(MAP_LABEL)
        .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: launchEvent.id }) } }),
    );

    await fireEvent.press(
      screen.getByRole('button', { name: i18n.t('events.sheet.meetingPoints') }),
    );

    // The route is /meeting-points/<eventId>, given as a path or as a pathname with params.
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
    const [target] = mockRouter.push.mock.calls[0] as [
      string | { pathname: string; params: { eventId: string } },
    ];
    const path =
      typeof target === 'string'
        ? target
        : target.pathname.replace('[eventId]', target.params.eventId);
    expect(path).toBe(`/meeting-points/${launchEvent.id}`);
  });

  it('opens the zones of the event from its summary (TG-72)', async () => {
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));
    await act(() =>
      screen
        .getByLabelText(MAP_LABEL)
        .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: launchEvent.id }) } }),
    );

    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.sheet.zones') }));

    // The route is /zones/<eventId>, given as a path or as a pathname with params.
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
    const [target] = mockRouter.push.mock.calls[0] as [
      string | { pathname: string; params: { eventId: string } },
    ];
    const path =
      typeof target === 'string'
        ? target
        : target.pathname.replace('[eventId]', target.params.eventId);
    expect(path).toBe(`/zones/${launchEvent.id}`);
  });

  // Found trying the app on a phone (TG-352): the sheet is a Modal, so it must not cover the
  // screen just opened; changed requirement of the person: coming back, the sheet is there again.
  it.each([
    ['the outings', 'events.sheet.outings'],
    ['the meeting points', 'events.sheet.meetingPoints'],
    ['the zones', 'events.sheet.zones'],
  ])(
    'hides the summary while %s are shown, and shows it again coming back (TG-352)',
    async (_, key) => {
      const view = await renderScreen();
      await waitForMapHtml((page) => page.includes(launchEvent.id));
      await act(() =>
        screen
          .getByLabelText(MAP_LABEL)
          .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: launchEvent.id }) } }),
      );
      await fireEvent.press(screen.getByRole('button', { name: i18n.t(key) }));
      expect(mockRouter.push).toHaveBeenCalledTimes(1);

      await setFocused(view, false);
      // A hidden Modal renders nothing: the summary does not cover the new screen.
      expect(screen.queryByTestId('event-sheet', { includeHiddenElements: true })).toBeNull();

      await setFocused(view, true);
      expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();
    },
  );

  it('closes the summary with its button', async () => {
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));
    await act(() =>
      screen
        .getByLabelText(MAP_LABEL)
        .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: launchEvent.id }) } }),
    );
    expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Tanca la fitxa' }));
    expect(screen.queryByRole('header', { name: launchEvent.title })).toBeNull();
  });

  it('shows that the events are loading (criterion 5)', async () => {
    jest.restoreAllMocks();
    mockEventsApi({ active: () => pending.neverAnswered() });

    await renderScreen();

    expect(screen.getByLabelText('Carregant esdeveniments')).toBeTruthy();
    // The map is still there under the status.
    expect(screen.getByLabelText(MAP_LABEL)).toBeTruthy();
  });

  it('shows an error with a retry button that loads the events again (criterion 5)', async () => {
    jest.restoreAllMocks();
    let activeCalls = 0;
    mockEventsApi({
      active: () => {
        activeCalls += 1;
        // The hook retries a transient error once: both attempts fail.
        return activeCalls <= 2
          ? problemResponse(500, 'INTERNAL_ERROR')
          : jsonResponse([meteorShowerEvent]);
      },
    });
    await renderScreen();

    expect(await findStatusAlert()).toHaveTextContent(
      'Alguna cosa ha anat malament. Torna-ho a provar.',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    await waitForMapHtml((page) => page.includes(launchEvent.id));
    expect(queryStatusAlerts()).toHaveLength(0);
  });

  it('says so when there are no events at all (criterion 5)', async () => {
    jest.restoreAllMocks();
    mockEventsApi({ active: () => jsonResponse([]), upcoming: () => jsonResponse([]) });

    await renderScreen();

    expect(
      await screen.findByText('No hi ha esdeveniments actius ni en els pròxims 30 dies.'),
    ).toBeTruthy();
  });

  it('says so when the filter leaves no events (criterion 5)', async () => {
    jest.restoreAllMocks();
    mockEventsApi({ active: () => jsonResponse([]) });
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));

    await fireEvent.press(screen.getByRole('radio', { name: 'Actius' }));

    expect(screen.getByText('Ara mateix no hi ha cap esdeveniment actiu.')).toBeTruthy();
  });

  it('points to the Agenda when none of the events has a place on the map (TG-728)', async () => {
    jest.restoreAllMocks();
    mockEventsApi({ upcoming: () => jsonResponse([lunarEvent]) });
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: 'Veure els esdeveniments' }));

    expect(mockRouter.push).toHaveBeenCalledWith('/events');
    expect(screen.queryByRole('button', { name: 'Veure la llista' })).toBeNull();
  });

  it('on wide screens opens the summary beside the map (responsive)', async () => {
    mockWide = true;
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));

    await act(() =>
      screen
        .getByLabelText(MAP_LABEL)
        .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: launchEvent.id }) } }),
    );

    expect(screen.getByTestId('event-sheet-side')).toBeTruthy();
    expect(screen.getByLabelText(MAP_LABEL)).toBeTruthy();
    expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();
  });

  it('on wide screens puts the summary in a row, beside the column of bar, map and controls (TG-647)', async () => {
    mockWide = true;
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));
    await act(() =>
      screen
        .getByLabelText(MAP_LABEL)
        .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: launchEvent.id }) } }),
    );

    const side = screen.getByTestId('event-sheet-side');
    const row = side.parent!;
    expect(StyleSheet.flatten(row.props.style).flexDirection).toBe('row');
    const column = columnOf(screen.getByTestId('map-top-bar'));
    expect(StyleSheet.flatten(column.parent!.props.style).flexDirection).toBe('row');
    expect(within(column.parent!).getByTestId('event-sheet-side')).toBeTruthy();
    expect(column).not.toBe(side);
    expect(within(column).getByTestId('map-area')).toBeTruthy();
    expect(within(column).getByTestId('map-controls')).toBeTruthy();
    expect(within(column).queryByTestId('event-sheet-side')).toBeNull();
  });

  it('on wide screens the column takes the whole width while no event is selected (TG-647)', async () => {
    mockWide = true;
    await renderScreen();

    expect(screen.queryByTestId('event-sheet-side')).toBeNull();
    const column = columnOf(screen.getByTestId('map-top-bar'));
    expect(StyleSheet.flatten(column.props.style).flex).toBe(1);
    expect(StyleSheet.flatten(column.parent!.props.style).flexDirection).toBe('row');
    expect(within(column).getByTestId('map-controls')).toBeTruthy();
  });

  it('on narrow screens the summary is a bottom modal sheet, not a side panel (TG-647)', async () => {
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));
    await act(() =>
      screen
        .getByLabelText(MAP_LABEL)
        .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: launchEvent.id }) } }),
    );

    expect(screen.queryByTestId('event-sheet-side')).toBeNull();
    const modal = screen.getByTestId('event-sheet');
    expect(modal.props.visible).toBe(true);
    expect(modal.props.transparent).toBe(true);
  });

  it('goes back to where the user came from', async () => {
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Torna' }));

    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('goes to the home screen when there is nowhere to go back to (a deep link)', async () => {
    mockRouter.canGoBack.mockReturnValue(false);
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Torna' }));

    expect(mockRouter.replace).toHaveBeenCalledWith('/');
    expect(mockRouter.back).not.toHaveBeenCalled();
  });
});

// TG-646 (TG-52): the outings on the map, next to the events.
describe('Events map screen with outings (TG-646)', () => {
  /** Events as in the rest of the file, plus the outings route of the API. */
  function mockApi(
    outings: () => Response | Promise<Response> = () => jsonResponse(outingPage([myOuting])),
  ) {
    jest.restoreAllMocks();
    const events = mockEventsApi();
    const base = events.getMockImplementation()!;
    events.mockImplementation(async (input, init) =>
      urlOf(input).pathname === '/api/outings' ? outings() : base(input, init),
    );
    return events;
  }

  function outingRequests(spy: jest.SpyInstance) {
    return spy.mock.calls
      .map(([input]) => urlOf(input as RequestInfo | URL))
      .filter((url) => url.pathname === '/api/outings');
  }

  async function tapMarker(id: string) {
    await act(() =>
      screen
        .getByLabelText(MAP_LABEL)
        .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: id }) } }),
    );
  }

  beforeEach(async () => {
    await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  });

  afterEach(async () => {
    await clearTokens();
  });

  it('asks for every future outing, not only the ones of the person or of an event (criterion 5)', async () => {
    const spy = mockApi();
    await renderScreen();
    await waitForMapHtml((page) => page.includes(myOuting.id));

    const [request, ...others] = outingRequests(spy);
    expect(others).toEqual([]);
    expect(request.searchParams.has('mine')).toBe(false);
    expect(request.searchParams.has('event_id')).toBe(false);
  });

  it('puts the outings on the map next to the events with the All filter (criterion 2)', async () => {
    mockApi();
    await renderScreen();

    const html = await waitForMapHtml((page) => page.includes(myOuting.id));
    expect(html).toContain(launchEvent.id);
    expect(html).toContain('"kind":"outing"');
  });

  it('names the marker of an outing with its title, "Sortida" and its date (criterion 4)', async () => {
    mockApi();
    await renderScreen();

    const html = await waitForMapHtml((page) => page.includes(myOuting.id));
    const OUTING_LABEL = describeOuting(myOuting, i18n.getFixedT('ca'), 'ca');
    expect(OUTING_LABEL).toContain(`${myOuting.title}, Sortida, `);
    expect(html).toContain(JSON.stringify(OUTING_LABEL).slice(1, -1));
  });

  it('shows only the outings with the Outings filter (criterion 2)', async () => {
    mockApi();
    await renderScreen();
    await waitForMapHtml((page) => page.includes(myOuting.id));

    await fireEvent.press(screen.getByRole('radio', { name: 'Sortides' }));

    const html = await waitForMapHtml((page) => !page.includes(launchEvent.id));
    expect(html).toContain(myOuting.id);
  });

  it('leaves the outings out with the Active and Upcoming filters (criterion 2)', async () => {
    mockApi();
    await renderScreen();
    await waitForMapHtml((page) => page.includes(myOuting.id));

    await fireEvent.press(screen.getByRole('radio', { name: 'Futurs' }));
    expect(await waitForMapHtml((page) => page.includes(launchEvent.id))).not.toContain(
      myOuting.id,
    );

    await fireEvent.press(screen.getByRole('radio', { name: 'Actius' }));
    expect(await waitForMapHtml((page) => !page.includes(launchEvent.id))).not.toContain(
      myOuting.id,
    );
  });

  it('TG-867 switches the summary between event and outing markers and closes the outing', async () => {
    mockApi();
    await renderScreen();
    await waitForMapHtml((page) => page.includes(myOuting.id));

    await tapMarker(launchEvent.id);
    expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();

    await tapMarker(myOuting.id);
    expect(screen.getByRole('header', { name: myOuting.title })).toBeTruthy();
    expect(screen.queryByRole('header', { name: launchEvent.title })).toBeNull();

    await tapMarker(launchEvent.id);
    expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();
    expect(screen.queryByRole('header', { name: myOuting.title })).toBeNull();

    await tapMarker(myOuting.id);
    await fireEvent.press(screen.getByRole('button', { name: 'Tanca la fitxa' }));
    expect(screen.queryByRole('header', { name: myOuting.title })).toBeNull();
  });

  it('hides the summary of the outing while its page is shown, and shows it again coming back (TG-352)', async () => {
    mockApi(() => jsonResponse(outingPage([otherOuting])));
    const view = await renderScreen();
    await waitForMapHtml((page) => page.includes(otherOuting.id));
    await act(() =>
      screen
        .getByLabelText(MAP_LABEL)
        .props.onMessage({ nativeEvent: { data: JSON.stringify({ select: otherOuting.id }) } }),
    );
    expect(screen.getByRole('header', { name: otherOuting.title })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.outings.open') }));
    expect(mockRouter.push).toHaveBeenCalledWith(`/outings/${otherOuting.id}`);

    await setFocused(view, false);
    expect(screen.queryByTestId('event-sheet', { includeHiddenElements: true })).toBeNull();

    await setFocused(view, true);
    expect(screen.getByRole('header', { name: otherOuting.title })).toBeTruthy();
  });

  describe('outings in several pages (TG-644)', () => {
    /** The events as in the rest of the file; the caller answers the outings by cursor. */
    function mockPages(answer: (cursor: string | null) => Response) {
      const spy = mockApi();
      const base = spy.getMockImplementation()!;
      spy.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = urlOf(input);
        if (url.pathname !== '/api/outings') return base(input, init);
        return answer(url.searchParams.get('cursor'));
      });
      return spy;
    }

    const twoPages = (cursor: string | null) =>
      cursor === 'c1'
        ? jsonResponse(outingPage([otherOuting]))
        : jsonResponse(outingPage([myOuting], 'c1'));

    it('asks for every page and puts the outings of all of them on the map', async () => {
      const spy = mockPages(twoPages);

      await renderScreen();

      await waitForMapHtml((page) => page.includes(myOuting.id) && page.includes(otherOuting.id));
      const requests = outingRequests(spy);
      expect(requests).toHaveLength(2);
      expect(requests[0].searchParams.has('cursor')).toBe(false);
      expect(requests[1].searchParams.get('cursor')).toBe('c1');
    });

    it('follows the cursors until there is none: three pages, three requests', async () => {
      const third = {
        ...otherOuting,
        id: '01a19288-a3f6-7576-a37b-8929dd7f4009',
        title: 'Tercera',
      };
      const spy = mockPages((cursor) => {
        if (cursor === 'c2') return jsonResponse(outingPage([third]));
        if (cursor === 'c1') return jsonResponse(outingPage([otherOuting], 'c2'));
        return jsonResponse(outingPage([myOuting], 'c1'));
      });

      await renderScreen();

      await waitForMapHtml((page) => page.includes(third.id));
      expect(outingRequests(spy)).toHaveLength(3);
    });

    it('stops at a page that fails: it does not ask for it again and again, and keeps the earlier ones', async () => {
      const spy = mockPages((cursor) =>
        cursor === 'c1'
          ? problemResponse(500, 'INTERNAL_ERROR')
          : jsonResponse(outingPage([myOuting], 'c1')),
      );

      await renderScreen();

      // The failed page (with its single retry) shows its warning: the chain has stopped there.
      expect(await findWarning()).toHaveTextContent(i18n.t('errors.INTERNAL_ERROR'));
      const settled = outingRequests(spy).length;
      expect(settled).toBeLessThanOrEqual(3);
      await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
      expect(outingRequests(spy)).toHaveLength(settled);
      const html = await waitForMapHtml((page) => page.includes(myOuting.id));
      expect(html).toContain(myOuting.id);
    });
  });

  describe('state with the All filter while the outings are still loading (TG-52)', () => {
    /** Events as given, outings that never answer. */
    function mockPendingOutings(routes: Parameters<typeof mockEventsApi>[0]) {
      jest.restoreAllMocks();
      const spy = mockEventsApi(routes);
      const base = spy.getMockImplementation()!;
      spy.mockImplementation(async (input, init) =>
        urlOf(input).pathname === '/api/outings'
          ? new Promise<Response>(() => undefined)
          : base(input, init),
      );
    }

    it('keeps loading, not "no results", when the events end empty first', async () => {
      mockPendingOutings({ active: () => jsonResponse([]), upcoming: () => jsonResponse([]) });
      await renderScreen();

      expect(await screen.findByLabelText(i18n.t('events.loading'))).toBeTruthy();
      expect(screen.queryByText(i18n.t('events.empty.all'))).toBeNull();
    });

    it('keeps loading, not "no location", when no event has a place on the map', async () => {
      mockPendingOutings({ upcoming: () => jsonResponse([lunarEvent]) });
      await renderScreen();

      expect(await screen.findByLabelText(i18n.t('events.loading'))).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Veure els esdeveniments' })).toBeNull();
    });
  });

  describe('state with the Outings filter (TG-52)', () => {
    async function chooseOutings() {
      await fireEvent.press(screen.getByRole('radio', { name: 'Sortides' }));
    }

    it('does not cover the outings with the error of the events', async () => {
      jest.restoreAllMocks();
      const spy = mockEventsApi({ active: () => problemResponse(500, 'INTERNAL_ERROR') });
      const base = spy.getMockImplementation()!;
      spy.mockImplementation(async (input, init) =>
        urlOf(input).pathname === '/api/outings'
          ? jsonResponse(outingPage([myOuting]))
          : base(input, init),
      );
      await renderScreen();

      await chooseOutings();

      await waitForMapHtml((page) => page.includes(myOuting.id));
      expect(queryStatusAlerts()).toHaveLength(0);
    });

    it('shows the error of the outings, not the empty state, when only they fail', async () => {
      mockApi(() => problemResponse(500, 'INTERNAL_ERROR'));
      await renderScreen();
      await waitForMapHtml((page) => page.includes(launchEvent.id));

      await chooseOutings();

      expect(await findStatusAlert()).toHaveTextContent(i18n.t('errors.INTERNAL_ERROR'));
      expect(screen.queryByText(i18n.t('events.empty.outings'))).toBeNull();
    });

    it('shows loading while the outings load, not the events', async () => {
      mockApi(() => new Promise<Response>(() => undefined));
      await renderScreen();
      await waitForMapHtml((page) => page.includes(launchEvent.id));

      await chooseOutings();

      expect(await screen.findByLabelText(i18n.t('events.loading'))).toBeTruthy();
    });
  });

  it('says so when there are no outings with the Outings filter', async () => {
    mockApi(() => jsonResponse(outingPage([])));
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));

    await fireEvent.press(screen.getByRole('radio', { name: 'Sortides' }));

    expect(await screen.findByText(i18n.t('events.empty.outings'))).toBeTruthy();
    expect(i18n.t('events.empty.outings')).not.toBe('events.empty.outings');
  });

  it('opens the summary of the outing the user taps, with the button to its page (criterion 3)', async () => {
    mockApi(() => jsonResponse(outingPage([myOuting, otherOuting])));
    await renderScreen();
    await waitForMapHtml((page) => page.includes(myOuting.id));

    await tapMarker(myOuting.id);

    expect(screen.getByRole('header', { name: myOuting.title })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.outings.open') }));
    expect(mockRouter.push).toHaveBeenCalledWith(`/outings/${myOuting.id}`);
  });

  it('still opens the summary of an event when the user taps its marker', async () => {
    mockApi();
    await renderScreen();
    await waitForMapHtml((page) => page.includes(myOuting.id));

    await tapMarker(launchEvent.id);

    expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();
    expect(screen.queryByRole('button', { name: i18n.t('events.outings.open') })).toBeNull();
  });

  /** The warning of the controls, the only alert on the screen while the events are fine. */
  async function findWarning() {
    const warning = await within(screen.getByTestId('map-controls')).findByRole('alert');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    return warning;
  }

  it('keeps the events on the map and warns in the controls with the message of the error (criterion 5)', async () => {
    mockApi(() => problemResponse(500, 'INTERNAL_ERROR'));
    await renderScreen();

    const html = await waitForMapHtml((page) => page.includes(launchEvent.id));
    expect(html).not.toContain(myOuting.id);
    expect(await findWarning()).toHaveTextContent(i18n.t('errors.INTERNAL_ERROR'));
  });

  it('warns with the message of the session when there is no session (INVALID_SESSION, criterion 5)', async () => {
    await clearTokens();
    mockApi();
    await renderScreen();

    await waitForMapHtml((page) => page.includes(launchEvent.id));
    const warning = await findWarning();
    expect(warning).toHaveTextContent(i18n.t('errors.INVALID_SESSION'));
    expect(i18n.t('errors.INVALID_SESSION')).not.toBe('errors.INVALID_SESSION');
  });

  it('warns with the message of whatever code the outings fail with', async () => {
    mockApi(() => problemResponse(404, 'NOT_FOUND'));
    await renderScreen();

    await waitForMapHtml((page) => page.includes(launchEvent.id));
    expect(await findWarning()).toHaveTextContent(i18n.t('errors.NOT_FOUND'));
  });

  it('shows the warning only with the Outings and All filters, not with Active nor Upcoming', async () => {
    mockApi(() => problemResponse(401, 'INVALID_SESSION'));
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));
    const text = i18n.t('errors.INVALID_SESSION');
    await findWarning();

    await fireEvent.press(screen.getByRole('radio', { name: 'Actius' }));
    expect(screen.queryByText(text)).toBeNull();

    await fireEvent.press(screen.getByRole('radio', { name: 'Futurs' }));
    expect(screen.queryByText(text)).toBeNull();

    await fireEvent.press(screen.getByRole('radio', { name: 'Tots' }));
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it('gives no warning when the outings load', async () => {
    mockApi();
    await renderScreen();
    await waitForMapHtml((page) => page.includes(myOuting.id));

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows an error status with the Outings filter when the outings fail (criterion 5)', async () => {
    mockApi(() => problemResponse(500, 'INTERNAL_ERROR'));
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));

    await fireEvent.press(screen.getByRole('radio', { name: 'Sortides' }));

    expect(await findStatusAlert()).toHaveTextContent(
      'Alguna cosa ha anat malament. Torna-ho a provar.',
    );
  });

  it('shows the message of the error code in the status of the Outings filter and in the warning (criterion 5)', async () => {
    await clearTokens();
    mockApi();
    await renderScreen();
    await waitForMapHtml((page) => page.includes(launchEvent.id));

    await fireEvent.press(screen.getByRole('radio', { name: 'Sortides' }));

    const text = i18n.t('errors.INVALID_SESSION');
    expect(await screen.findAllByText(text)).toHaveLength(2);
    expect(screen.getAllByRole('alert')).toHaveLength(2);
  });
});

describe('Events map: updated on (TG-66 #793, PR 5b)', () => {
  afterEach(async () => {
    await setConnection(true);
  });

  it('says offline when the data on screen was read', async () => {
    const clock = freezeUpdatedAt();
    await renderScreen();
    await waitForMapHtml((html) => html.includes(launchEvent.title));
    clock.mockRestore();

    await setConnection(false);

    expect(screen.getByText(updatedAtText())).toBeOnTheScreen();
  });
});
