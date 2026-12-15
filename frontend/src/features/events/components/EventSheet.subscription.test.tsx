import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { launchEvent, lunarEvent } from '../../../../__mocks__/events';
import { myOuting } from '../../../../__mocks__/outings';
import i18n from '../../../shared/i18n';
import { saveTokens } from '../../auth/tokenStorage';
import { type ClassifiedEvent, classifyEvents } from '../classifyEvents';
import { EventSheet } from './EventSheet';

// Issue #666 (Taiga): from the map there was no way to follow an event. The summary of the map
// and of the Agenda now has the same star as the list, with the same state.

// SecureStore is native: an in-memory store, since the subscriptions need the session.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../../outings/hooks/useEventTitle', () => ({ useEventTitle: () => undefined }));
jest.mock('../../auth/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ data: undefined }),
}));
// Each BlurView is a View with a test id, so the test can count the glass layers.
jest.mock('expo-blur', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    BlurView: (props: object) => createElement(View, { ...props, testID: 'blur-view' }),
  };
});
// The photos of the event are tested on their own; here only where they go (TG-960).
jest.mock('../../posts/components/EventPhotoCarousel', () => ({
  EventPhotoCarousel: () => {
    const { View: MockView } = jest.requireActual<typeof import('react-native')>('react-native');
    return <MockView testID="event-photo-carousel" />;
  },
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const t = i18n.t.bind(i18n);
/** Name of the star of an event: «Segueix <title>» in Catalan, as in the list. */
const follow = (title: string) => t('events.subscription.follow', { title });
const ALREADY_ENDED = 'Aquest esdeveniment ja ha acabat.';

const [launch] = classifyEvents([], [launchEvent]).all;

type Route = () => Response | Promise<Response>;
let api: { mine: Route; subscribe: Route; unsubscribe: Route };
let fetchSpy: jest.SpyInstance;
let client: QueryClient;

function urlOf(input: RequestInfo | URL): URL {
  if (typeof input === 'string') return new URL(input);
  return input instanceof URL ? input : new URL(input.url);
}

function methodOf(input: RequestInfo | URL, init?: RequestInit): string {
  if (typeof input === 'object' && 'method' in input) return input.method;
  return init?.method ?? 'GET';
}

/** Paths of the requests sent with `method` to the subscription of an event. */
function requests(method: 'PUT' | 'DELETE'): string[] {
  return fetchSpy.mock.calls
    .filter(([input, init]) => methodOf(input, init) === method)
    .map(([input]) => urlOf(input).pathname);
}

async function renderSheet(
  event: ClassifiedEvent | null,
  {
    side = false,
    outing = null,
    onClose = jest.fn(),
  }: { side?: boolean; outing?: typeof myOuting | null; onClose?: () => void } = {},
) {
  return render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <EventSheet event={event} outing={outing} onClose={onClose} side={side} />
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api = {
    mine: () => jsonResponse([]),
    subscribe: () => new Response(null, { status: 201 }),
    unsubscribe: () => new Response(null, { status: 204 }),
  };
  fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = urlOf(input);
    const method = methodOf(input, init);
    if (url.pathname === '/api/me/subscriptions') return api.mine();
    // The sheet also asks for the 24-hour photos of the event (TG-68).
    if (url.pathname.endsWith('/stories')) return jsonResponse({ stories: [] });
    if (/^\/api\/events\/[^/]+\/subscription$/.test(url.pathname)) {
      if (method === 'PUT') return api.subscribe();
      if (method === 'DELETE') return api.unsubscribe();
    }
    throw new Error(`unexpected request ${method} ${url.pathname}`);
  });
});

afterEach(() => {
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('EventSheet: follow the event (issue #666)', () => {
  it('has the star of the list, unmarked when the event is not followed', async () => {
    await renderSheet(launch);

    expect(
      await screen.findByRole('button', {
        name: follow(launchEvent.title),
        selected: false,
        disabled: false,
      }),
    ).toBeTruthy();
  });

  it('marks the star when the user already follows the event', async () => {
    api.mine = () => jsonResponse([launchEvent, lunarEvent]);
    await renderSheet(launch);

    expect(
      await screen.findByRole('button', { name: follow(launchEvent.title), selected: true }),
    ).toBeTruthy();
  });

  it('leaves the star unmarked when the user follows other events only', async () => {
    api.mine = () => jsonResponse([lunarEvent]);
    await renderSheet(launch);

    expect(
      await screen.findByRole('button', {
        name: follow(launchEvent.title),
        selected: false,
        disabled: false,
      }),
    ).toBeTruthy();
  });

  it('disables the star until the subscriptions arrive, since its state could be wrong', async () => {
    let answer!: (response: Response) => void;
    api.mine = () => new Promise<Response>((done) => (answer = done));
    await renderSheet(launch);

    expect(
      await screen.findByRole('button', { name: follow(launchEvent.title), disabled: true }),
    ).toBeTruthy();

    await act(async () => answer(jsonResponse([])));

    expect(
      await screen.findByRole('button', { name: follow(launchEvent.title), disabled: false }),
    ).toBeTruthy();
  });

  // Review of the PR #218: from the map nothing else says it (gestio-errors).
  it('says why the star is disabled when the subscriptions fail, and a retry enables it', async () => {
    let failing = true;
    api.mine = () =>
      failing ? problemResponse(500, 'INTERNAL_ERROR') : jsonResponse([launchEvent]);
    await renderSheet(launch);

    // A 500 is transient: the subscriptions are asked once more, about a second later.
    expect(
      await screen.findByText(t('events.subscription.unavailable'), {}, { timeout: 3000 }),
    ).toBeTruthy();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Alguna cosa ha anat malament. Torna-ho a provar.',
    );
    expect(
      screen.getByRole('button', { name: follow(launchEvent.title), disabled: true }),
    ).toBeTruthy();

    failing = false;
    await fireEvent.press(screen.getByRole('button', { name: t('events.retry') }));

    expect(
      await screen.findByRole('button', {
        name: follow(launchEvent.title),
        selected: true,
        disabled: false,
      }),
    ).toBeTruthy();
    expect(screen.queryByText(t('events.subscription.unavailable'))).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  // Review of the PR #218: a StatusPanel here was glass inside the glass of the sheet, and its
  // `flex: 1` took half of the height of the side panel from the content.
  it('says it inside the side panel, without a glass of its own or taking the height of the content', async () => {
    api.mine = () => problemResponse(403, 'ACCOUNT_SUSPENDED');
    await renderSheet(launch, { side: true });

    const alert = await screen.findByRole('alert');
    expect(screen.getAllByTestId('glass-panel')).toHaveLength(1);
    // The first ancestor of the notice that grows is the column of the sheet, with the content.
    let node = alert.parent;
    while (node && !(Number(StyleSheet.flatten(node.props.style)?.flex) > 0)) node = node.parent;
    expect(node).not.toBeNull();
    expect(within(node!).getByText(t('events.sheet.start'))).toBeTruthy();
  });

  it('puts the subscription notices after the header and before the start and the section of photos, which closes the scroll (TG-962)', async () => {
    api.mine = () => problemResponse(403, 'ACCOUNT_SUSPENDED');
    await renderSheet(launch);
    await screen.findByText(t('events.subscription.unavailable'));

    const tree = JSON.stringify(screen.toJSON());
    const order = [
      tree.indexOf(JSON.stringify(launchEvent.title)),
      tree.indexOf(JSON.stringify(t('events.subscription.unavailable'))),
      tree.indexOf(JSON.stringify(t('events.sheet.start'))),
      tree.indexOf('"event-photo-carousel"'),
    ];
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
  });

  it('offers no retry when the failure of the subscriptions is not transient', async () => {
    api.mine = () => problemResponse(403, 'ACCOUNT_SUSPENDED');
    await renderSheet(launch);

    expect(await screen.findByText(t('events.subscription.unavailable'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('events.retry') })).toBeNull();
  });

  it('TG-866 keeps the header fixed while the warning and details scroll on a short wide panel', async () => {
    const sendAccessibilityEvent = jest
      .spyOn(ReactNative.AccessibilityInfo, 'sendAccessibilityEvent')
      .mockImplementation();
    jest.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({
      width: 1100,
      height: 280,
      scale: 1,
      fontScale: 2,
    });
    api.mine = () => problemResponse(403, 'ACCOUNT_SUSPENDED');
    const onClose = jest.fn();
    await renderSheet(launch, { side: true, onClose });

    const unavailable = t('events.subscription.unavailable');
    await screen.findByText(unavailable);
    const scroll = screen
      .root!.queryAll((node) => node.type === 'RCTScrollView')
      .find((node) => {
        const content = within(node);
        return (
          content.queryByText(unavailable) !== null &&
          content.queryByText(t('events.sheet.start')) !== null &&
          content.queryByText(launchEvent.summary) !== null
        );
      });

    expect(scroll).toBeDefined();
    expect(sendAccessibilityEvent).toHaveBeenCalledWith(expect.anything(), 'focus');
    expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();
    expect(within(scroll!).queryByRole('header', { name: launchEvent.title })).toBeNull();
    const closeLabel = t('events.sheet.close');
    const close = screen.getByRole('button', { name: closeLabel });
    expect(within(scroll!).queryByRole('button', { name: closeLabel })).toBeNull();
    const buttonLabels = screen
      .getAllByRole('button')
      .map((button) => button.props.accessibilityLabel);
    const followIndex = buttonLabels.indexOf(follow(launchEvent.title));
    expect(followIndex).toBeGreaterThanOrEqual(0);
    expect(buttonLabels.indexOf(closeLabel)).toBe(followIndex + 1);
    await fireEvent.press(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('says nothing about the subscriptions while they load or once they are here', async () => {
    let answer!: (response: Response) => void;
    api.mine = () => new Promise<Response>((done) => (answer = done));
    await renderSheet(launch);
    await screen.findByRole('button', { name: follow(launchEvent.title), disabled: true });

    expect(screen.queryByText(t('events.subscription.unavailable'))).toBeNull();
    await act(async () => answer(jsonResponse([])));
    await screen.findByRole('button', { name: follow(launchEvent.title), disabled: false });
    expect(screen.queryByText(t('events.subscription.unavailable'))).toBeNull();
  });

  it('follows the event when the star is pressed', async () => {
    // As the API: once followed, the subscriptions asked again have it.
    let followed: (typeof launchEvent)[] = [];
    api.mine = () => jsonResponse(followed);
    api.subscribe = () => {
      followed = [launchEvent];
      return new Response(null, { status: 201 });
    };
    await renderSheet(launch);

    await fireEvent.press(
      await screen.findByRole('button', { name: follow(launchEvent.title), disabled: false }),
    );

    expect(
      await screen.findByRole('button', { name: follow(launchEvent.title), selected: true }),
    ).toBeTruthy();
    expect(requests('PUT')).toEqual([`/api/events/${launchEvent.id}/subscription`]);
  });

  it('stops following the event when the star is pressed again', async () => {
    api.mine = () => jsonResponse([launchEvent]);
    await renderSheet(launch);

    await fireEvent.press(
      await screen.findByRole('button', { name: follow(launchEvent.title), selected: true }),
    );

    await waitFor(() =>
      expect(requests('DELETE')).toEqual([`/api/events/${launchEvent.id}/subscription`]),
    );
  });

  it('unmarks the star and says why in the sheet when the event has already ended (409)', async () => {
    api.subscribe = () => problemResponse(409, 'EVENT_ALREADY_ENDED');
    await renderSheet(launch);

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
    api.subscribe = () => {
      calls += 1;
      return calls === 1
        ? problemResponse(409, 'EVENT_ALREADY_ENDED')
        : new Promise<Response>(() => undefined);
    };
    await renderSheet(launch);
    await fireEvent.press(
      await screen.findByRole('button', { name: follow(launchEvent.title), disabled: false }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(ALREADY_ENDED);

    await fireEvent.press(screen.getByRole('button', { name: follow(launchEvent.title) }));

    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('has the star on wide screens too', async () => {
    await renderSheet(launch, { side: true });

    expect(await screen.findByRole('button', { name: follow(launchEvent.title) })).toBeTruthy();
  });

  it('has no star for an outing, which is not an event to follow', async () => {
    await renderSheet(null, { outing: myOuting });

    await screen.findByRole('header', { name: myOuting.title });
    expect(screen.queryByRole('button', { name: /^Segueix/ })).toBeNull();
  });
});
