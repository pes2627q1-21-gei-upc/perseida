import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { launchEvent, lunarEvent, meteorShowerEvent } from '../../../../__mocks__/events';
import { outingPage } from '../../../../__mocks__/outings';
import MapScreen from '../../../app/(app)/map';
import i18n from '../../../shared/i18n';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import { eventKeys, MAP_UPCOMING_DAYS } from '../hooks/useEvents';
import { EventSearchFiltersProvider } from '../EventSearchFiltersContext';

// TG-75 (task TG-776): /map?eventId=<id>, the target of a reminder tap, opens that event's sheet.
let mockParams: Record<string, string | undefined> = {};
let mockFocused = true;
const mockRouter = {
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
  push: jest.fn(),
  replace: jest.fn(),
  setParams: jest.fn(),
};
const mockNavigation = { setParams: jest.fn() };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useNavigation: () => mockNavigation,
  useIsFocused: () => mockFocused,
  useLocalSearchParams: () => mockParams,
}));

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

jest.mock('react-native-webview', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { WebView: (props: object) => createElement(View, props) };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const UNKNOWN_ID = '01a19288-0000-7000-8000-00000000dead';

let client: QueryClient;
let releaseEvents: () => void;

function urlOf(input: RequestInfo | URL): URL {
  if (typeof input === 'string') return new URL(input);
  return input instanceof URL ? input : new URL(input.url);
}

/** The events answer only when the test releases them, to look at the screen while loading. */
function mockEventsApi({ held = false } = {}) {
  const gate = new Promise<void>((resolve) => {
    releaseEvents = resolve;
  });
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const { pathname } = urlOf(input);
    if (held) await gate;
    if (pathname === '/api/outings') return jsonResponse(outingPage([]));
    if (pathname.endsWith('/posts')) return jsonResponse({ items: [], next_cursor: null });
    if (pathname.endsWith('/stories')) return jsonResponse({ stories: [] });
    if (pathname === '/api/events/active') return jsonResponse([meteorShowerEvent]);
    if (pathname === '/api/events/upcoming') return jsonResponse([launchEvent, lunarEvent]);
    // The sheet shows the star of the event with the subscriptions of the user (issue #666).
    if (pathname === '/api/me/subscriptions') return jsonResponse([]);
    throw new Error(`unexpected request to ${pathname}`);
  });
}

function tree() {
  return (
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>
        <EventSearchFiltersProvider>
          <MapScreen />
        </EventSearchFiltersProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('ca');
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  mockParams = {};
  mockFocused = true;
  mockRouter.setParams.mockReset();
  mockNavigation.setParams.mockReset();
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(async () => {
  await clearTokens();
  client.clear();
  jest.restoreAllMocks();
});

describe('Map screen opened by a reminder (TG-75)', () => {
  it('opens the sheet of the event of ?eventId once the events are loaded', async () => {
    mockParams = { eventId: launchEvent.id };
    mockEventsApi();

    await render(tree());

    expect(await screen.findByText(launchEvent.title)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tanca la fitxa' })).toBeTruthy();
  });

  it('opens an event that has no location (only in the list) too', async () => {
    mockParams = { eventId: meteorShowerEvent.id };
    mockEventsApi();

    await render(tree());

    expect(await screen.findByRole('button', { name: 'Tanca la fitxa' })).toBeTruthy();
    expect(screen.getAllByText(meteorShowerEvent.title).length).toBeGreaterThan(0);
  });

  it('opens nothing while the events are loading, and opens it when they arrive', async () => {
    mockParams = { eventId: launchEvent.id };
    mockEventsApi({ held: true });

    await render(tree());

    expect(screen.queryByRole('button', { name: 'Tanca la fitxa' })).toBeNull();
    expect(mockRouter.setParams).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();

    releaseEvents();

    expect(await screen.findByRole('button', { name: 'Tanca la fitxa' })).toBeTruthy();
  });

  it('clears the param once it opened the sheet, so back or refresh do not reopen it', async () => {
    mockParams = { eventId: launchEvent.id };
    mockEventsApi();

    await render(tree());

    await waitFor(() =>
      expect(mockNavigation.setParams).toHaveBeenCalledWith({ eventId: undefined }),
    );
    expect(mockNavigation.setParams).toHaveBeenCalledTimes(1);
    expect(mockRouter.setParams).not.toHaveBeenCalled();
  });

  it('does not reopen the sheet after the person closes it, even if the param is still there', async () => {
    mockParams = { eventId: launchEvent.id };
    mockEventsApi();
    const view = await render(tree());
    await fireEvent.press(await screen.findByRole('button', { name: 'Tanca la fitxa' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Tanca la fitxa' })).toBeNull(),
    );

    await view.rerender(tree());

    expect(screen.queryByRole('button', { name: 'Tanca la fitxa' })).toBeNull();
  });

  it('opens the sheet of a second reminder tapped while the map is already open', async () => {
    mockParams = { eventId: launchEvent.id };
    mockEventsApi();
    const view = await render(tree());
    await fireEvent.press(await screen.findByRole('button', { name: 'Tanca la fitxa' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Tanca la fitxa' })).toBeNull(),
    );

    mockParams = { eventId: meteorShowerEvent.id };
    await view.rerender(tree());

    expect(await screen.findByRole('button', { name: 'Tanca la fitxa' })).toBeTruthy();
  });

  it('says, as an alert, that the event is no longer available when it is not among the loaded ones', async () => {
    mockParams = { eventId: UNKNOWN_ID };
    mockEventsApi();

    await render(tree());

    const alert = await screen.findByRole('alert');
    // The map only holds the coming events, so the event may exist but be over: do not say it is gone.
    expect(alert).toHaveTextContent('Aquest esdeveniment ja no està disponible.');
    expect(screen.queryByRole('button', { name: 'Tanca la fitxa' })).toBeNull();
  });

  it('lets the person dismiss the not-found error and clears the param', async () => {
    mockParams = { eventId: UNKNOWN_ID };
    mockEventsApi();
    await render(tree());
    await screen.findByRole('alert');

    await fireEvent.press(screen.getByRole('button', { name: 'Tanca' }));

    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(mockNavigation.setParams).toHaveBeenCalledWith({ eventId: undefined });
  });

  it('revalidates cached events and opens a reminder when the event is newly available', async () => {
    mockParams = { eventId: launchEvent.id };
    client.setQueryData(eventKeys.active(), [meteorShowerEvent]);
    client.setQueryData(eventKeys.upcoming(MAP_UPCOMING_DAYS), [lunarEvent]);
    const fetchSpy = mockEventsApi();

    await render(tree());

    expect(await screen.findByText(launchEvent.title)).toBeTruthy();
    expect(fetchSpy).toHaveBeenCalled();
  });

  it('closes an existing event sheet when a refreshed reminder target is unavailable', async () => {
    mockParams = { eventId: launchEvent.id };
    client.setQueryData(eventKeys.active(), [meteorShowerEvent]);
    client.setQueryData(eventKeys.upcoming(MAP_UPCOMING_DAYS), [launchEvent, lunarEvent]);
    mockEventsApi();
    const view = await render(tree());
    expect(await screen.findByRole('button', { name: 'Tanca la fitxa' })).toBeTruthy();

    mockParams = { eventId: UNKNOWN_ID };
    await view.rerender(tree());

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tanca la fitxa' })).toBeNull();
  });

  it('keeps the reminder pending when revalidation fails and retries the lookup', async () => {
    mockParams = { eventId: launchEvent.id };
    client.setQueryData(eventKeys.active(), [meteorShowerEvent]);
    client.setQueryData(eventKeys.upcoming(MAP_UPCOMING_DAYS), [lunarEvent]);
    let failing = true;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname } = urlOf(input);
      // The sheet loads the subscriptions of the user (issue #666): they work.
      if (pathname === '/api/me/subscriptions') return jsonResponse([]);
      if (pathname === '/api/outings') return jsonResponse(outingPage([]));
      if (pathname.endsWith('/stories')) return jsonResponse({ stories: [] });
      if (pathname.endsWith('/posts')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (failing) return problemResponse(503, 'INTERNAL_ERROR');
      if (pathname === '/api/events/active') return jsonResponse([meteorShowerEvent]);
      if (pathname === '/api/events/upcoming') return jsonResponse([launchEvent, lunarEvent]);
      throw new Error(`unexpected request to ${pathname}`);
    });

    await render(tree());

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(mockNavigation.setParams).not.toHaveBeenCalled();

    failing = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    expect(await screen.findByRole('button', { name: 'Tanca la fitxa' })).toBeTruthy();
    expect(mockNavigation.setParams).toHaveBeenCalledWith({ eventId: undefined });
  });

  it('keeps the event pending while the events fail to load, and opens it when a retry succeeds', async () => {
    mockParams = { eventId: launchEvent.id };
    let failing = true;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname } = urlOf(input);
      // The sheet loads the subscriptions of the user (issue #666): they work.
      if (pathname === '/api/me/subscriptions') return jsonResponse([]);
      if (pathname === '/api/outings') return jsonResponse(outingPage([]));
      if (pathname.endsWith('/stories')) return jsonResponse({ stories: [] });
      if (pathname.endsWith('/posts')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (failing) return problemResponse(500, 'INTERNAL_ERROR');
      if (pathname === '/api/events/active') return jsonResponse([meteorShowerEvent]);
      return jsonResponse([launchEvent, lunarEvent]);
    });
    await render(tree());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Alguna cosa ha anat malament. Torna-ho a provar.');
    // The event is neither opened, nor reported as gone, nor was the param consumed.
    expect(screen.queryByRole('button', { name: 'Tanca la fitxa' })).toBeNull();
    expect(mockRouter.setParams).not.toHaveBeenCalled();

    failing = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    expect(await screen.findByRole('button', { name: 'Tanca la fitxa' })).toBeTruthy();
    expect(screen.queryByText('Aquest esdeveniment ja no està disponible.')).toBeNull();
  });

  it('opens the sheet when a failed revalidation is followed by the lists refreshing with the event', async () => {
    mockParams = { eventId: launchEvent.id };
    client.setQueryData(eventKeys.active(), [meteorShowerEvent]);
    client.setQueryData(eventKeys.upcoming(MAP_UPCOMING_DAYS), [lunarEvent]);
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname } = urlOf(input);
      // The sheet loads the subscriptions of the user (issue #666): they work.
      if (pathname === '/api/me/subscriptions') return jsonResponse([]);
      if (pathname === '/api/outings') return jsonResponse(outingPage([]));
      if (pathname.endsWith('/stories')) return jsonResponse({ stories: [] });
      if (pathname.endsWith('/posts')) return jsonResponse({ items: [], next_cursor: null });
      return problemResponse(503, 'INTERNAL_ERROR');
    });
    await render(tree());
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(mockNavigation.setParams).not.toHaveBeenCalled();

    // Another screen (or an invalidation) refreshes the lists, now with the event.
    await act(async () => {
      client.setQueryData(eventKeys.upcoming(MAP_UPCOMING_DAYS), [launchEvent, lunarEvent]);
    });

    expect(await screen.findByRole('button', { name: 'Tanca la fitxa' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(mockNavigation.setParams).toHaveBeenCalledWith({ eventId: undefined });
  });

  it('does not bring back an old unavailable notice when a later reminder opens from the cache', async () => {
    mockParams = { eventId: UNKNOWN_ID };
    mockEventsApi();
    const view = await render(tree());
    expect(await screen.findByRole('alert')).toBeTruthy();

    mockParams = { eventId: launchEvent.id };
    await view.rerender(tree());
    expect(await screen.findByRole('button', { name: 'Tanca la fitxa' })).toBeTruthy();

    // The param is cleared once the sheet opened: the first reminder's notice must stay gone.
    mockParams = {};
    await view.rerender(tree());

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('drops the unavailable notice when the map loses focus, so it is not stale on return', async () => {
    mockParams = { eventId: UNKNOWN_ID };
    mockEventsApi();
    const view = await render(tree());
    expect(await screen.findByRole('alert')).toBeTruthy();

    mockFocused = false;
    await view.rerender(tree());

    expect(screen.queryByRole('alert')).toBeNull();

    mockFocused = true;
    await view.rerender(tree());

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows no error and opens nothing without ?eventId', async () => {
    mockEventsApi();

    await render(tree());
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tanca la fitxa' })).toBeNull();
    expect(mockRouter.setParams).not.toHaveBeenCalled();
  });
});
