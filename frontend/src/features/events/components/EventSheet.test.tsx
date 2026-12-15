import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { AccessibilityInfo, BackHandler, Linking, Platform, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  launchEvent,
  lunarEvent,
  meteorShowerEvent,
  solarEvent,
} from '../../../../__mocks__/events';
import { makePost } from '../../../../__mocks__/posts';
import { myOuting, otherOuting } from '../../../../__mocks__/outings';
import i18n from '../../../shared/i18n';
import {
  focusRingShadow,
  readingMaxWidth,
  spacing,
  touch,
  typography,
} from '../../../shared/theme';
import { colors } from '../../../shared/theme/colors';
import { type ClassifiedEvent, classifyEvents } from '../classifyEvents';
import { formatEventDateTime, formatEventWhere } from '../formatEvent';
import { EventSheet } from './EventSheet';

// SecureStore is native: an empty in-memory store, so the posts of the sheet have no session.
// The title of the event of an outing comes from the events of the map: here it is a given.
let mockEventTitle: string | undefined;
jest.mock('../../outings/hooks/useEventTitle', () => ({ useEventTitle: () => mockEventTitle }));

let mockCurrentUserId: string | undefined;
jest.mock('../../auth/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ data: mockCurrentUserId ? { id: mockCurrentUserId } : undefined }),
}));
const mockPush = jest.fn();
// The best photo of the event, as the hook gives it: no real request (and no act() warnings).
type MockBest = { data?: { post: ReturnType<typeof makePost> | null }; isError?: boolean };
let mockBest: MockBest = { data: { post: null } };
jest.mock('../../posts/hooks/usePhotoVotes', () => ({ useBestPhoto: () => mockBest }));
// The row of photos has its own tests: here it only shows the event it is mounted with (TG-957).
jest.mock('../../posts/components/EventPostsStrip', () => ({
  EventPostsStrip: (props: { eventId: string }) => {
    const { Text: MockText } = jest.requireActual<typeof import('react-native')>('react-native');
    return <MockText testID="event-posts-strip">{props.eventId}</MockText>;
  },
}));
const mockOpenUserCard = jest.fn();
jest.mock('../../follows/components/UserQuickCardProvider', () => ({
  useUserQuickCard: () => ({ openUserCard: mockOpenUserCard }),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async () => undefined),
  getItemAsync: jest.fn(async () => null),
  deleteItemAsync: jest.fn(async () => undefined),
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};
const PRESSED_FEEDBACK_HOLD_MS = 400;
const PRESSED_FEEDBACK_CHECKPOINT_MS = 150;

const { active, upcoming } = classifyEvents([meteorShowerEvent], [launchEvent, solarEvent]);
const [leonids] = active;
const [launch, eclipse] = upcoming;

async function renderSheet(
  event: ClassifiedEvent | null,
  onClose = jest.fn(),
  side = false,
  onShowOutings?: (eventId: string) => void,
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <EventSheet event={event} onClose={onClose} side={side} onShowOutings={onShowOutings} />
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

type SheetProps = Parameters<typeof EventSheet>[0];

async function renderWith(props: Partial<SheetProps>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <EventSheet event={null} onClose={jest.fn()} {...props} />
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

function directButtonSurface(button: ReturnType<typeof screen.getByRole>) {
  return screen
    .root!.queryAll(
      (node) =>
        node.parent === button &&
        (node.type === 'View' || node.type === 'RCTView') &&
        typeof node.props.style !== 'function',
    )
    .at(0);
}

beforeEach(() => {
  mockBest = { data: { post: null } };
});

afterEach(() => {
  // Linking.openURL is already a mock in jest-expo: clear its calls between tests.
  jest.clearAllMocks();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function pausedLongPressUser(onHoldStarted: () => void) {
  return userEvent.setup({
    // Let userEvent advance the press to the check point, then let the test finish the hold.
    advanceTimers: (ms) => {
      jest.advanceTimersByTime(
        ms === PRESSED_FEEDBACK_HOLD_MS ? PRESSED_FEEDBACK_CHECKPOINT_MS : ms,
      );
      if (ms === PRESSED_FEEDBACK_HOLD_MS) onHoldStarted();
    },
  });
}

describe('EventSheet', () => {
  it('shows nothing while no event is selected', async () => {
    await renderSheet(null);

    expect(screen.queryByRole('header')).toBeNull();
  });

  it('shows the title and the start and end dates (criterion 3)', async () => {
    await renderSheet(launch);

    expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();
    expect(screen.getByText('Inici')).toBeTruthy();
    expect(
      screen.getByText(formatEventDateTime(launchEvent.starts_at, i18n.language)),
    ).toBeTruthy();
    expect(screen.getByText('Fi')).toBeTruthy();
    expect(screen.getByText(formatEventDateTime(launchEvent.ends_at, i18n.language))).toBeTruthy();
  });

  it('no longer shows the category nor the «Active» label under the title (TG-957)', async () => {
    await renderSheet(leonids);

    expect(screen.queryByText(i18n.t(`events.category.${leonids.category}`))).toBeNull();
    expect(screen.queryByText(i18n.t('events.status.active'))).toBeNull();
  });

  it('no longer has the 24-hour stories nor the feed of posts in the summary (TG-957)', async () => {
    await renderSheet(launch);

    expect(screen.queryByRole('header', { name: 'Fotos de les últimes 24 h' })).toBeNull();
    expect(screen.queryByRole('header', { name: 'Publicacions' })).toBeNull();
    expect(screen.queryByLabelText('La teva publicació')).toBeNull();
  });

  it('mounts the row of photos with the id of the event (TG-957)', async () => {
    await renderSheet(launch);

    expect(screen.getByTestId('event-posts-strip')).toHaveTextContent(launch.id);
  });

  it('has no row of photos for an outing (TG-957)', async () => {
    await renderWith({ outing: myOuting });

    expect(screen.queryByTestId('event-posts-strip')).toBeNull();
  });

  it('adds the summary and where the event can be seen', async () => {
    await renderSheet(launch);

    expect(screen.getByText(launchEvent.summary)).toBeTruthy();
    expect(screen.getByText('28,56° N · 80,58° O')).toBeTruthy();
  });

  it('says where an event that is happening now can be seen, without the «Active now» label (TG-957)', async () => {
    await renderSheet(leonids);

    expect(screen.queryByText('Actiu ara')).toBeNull();
    expect(screen.getByText('Visible des de qualsevol lloc')).toBeTruthy();
  });

  it('opens the source in the browser', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderSheet(eclipse);

    await fireEvent.press(screen.getByRole('link', { name: 'Més informació' }));

    expect(openURL).toHaveBeenCalledWith(solarEvent.source_url);
  });

  it('has no source link when the event has no source', async () => {
    await renderSheet(classifyEvents([], [lunarEvent]).all[0]);

    expect(screen.queryByRole('link', { name: 'Més informació' })).toBeNull();
  });

  it('never opens a source that is not plain https', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderSheet({ ...launch, source_url: 'javascript:alert(1)' });

    expect(screen.queryByRole('link', { name: 'Més informació' })).toBeNull();
    expect(openURL).not.toHaveBeenCalled();
  });

  it('is the opaque glass on Android, so the list behind never shows through the text (TG-833)', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderSheet(launch);

    for (const panel of screen.getAllByTestId('glass-panel')) {
      expect(panel).toHaveStyle({ backgroundColor: colors.dia.surface.glassSolid });
    }
  });

  it('closes with its button', async () => {
    const onClose = jest.fn();
    await renderSheet(launch, onClose);

    await fireEvent.press(screen.getByRole('button', { name: 'Tanca la fitxa' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a visible keyboard focus ring on the close button (TG-866)', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    await renderSheet(launch);
    const close = screen.getByRole('button', { name: 'Tanca la fitxa' });
    const surface = directButtonSurface(close);
    expect(surface).toBeDefined();
    expect(typeof surface!.props.style).not.toBe('function');
    expect(StyleSheet.flatten(close.props.style).width).toBeGreaterThanOrEqual(touch.min);
    expect(StyleSheet.flatten(close.props.style).height).toBeGreaterThanOrEqual(touch.min);
    expect(StyleSheet.flatten(surface!.props.style)).toMatchObject({
      width: touch.min,
      height: touch.min,
      borderRadius: expect.any(Number),
    });
    const focusStyle = () => StyleSheet.flatten(surface!.props.style).boxShadow;

    expect(focusStyle()).toBeUndefined();

    await fireEvent(close, 'focus');

    expect(focusStyle()).toBe(focusRingShadow(colors.dia.focusRing));

    await fireEvent(close, 'blur');

    expect(focusStyle()).toBeUndefined();
  });

  it('at night lights up the close button while it is held, with the layer over the glass (TG-650)', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('dark');
    await renderSheet(launch);
    const close = screen.getByRole('button', { name: 'Tanca la fitxa' });
    const surface = directButtonSurface(close);
    expect(surface).toBeDefined();
    expect(typeof surface!.props.style).not.toBe('function');
    expect(StyleSheet.flatten(surface!.props.style)).toMatchObject({
      width: touch.min,
      height: touch.min,
      backgroundColor: 'transparent',
    });
    jest.useFakeTimers();

    // While the finger is down (a long press holds it), the button shows the pressed layer.
    let holdStarted!: () => void;
    const started = new Promise<void>((resolve) => (holdStarted = resolve));
    const holding = pausedLongPressUser(holdStarted).longPress(close, {
      duration: PRESSED_FEEDBACK_HOLD_MS,
    });
    await started;

    expect(StyleSheet.flatten(directButtonSurface(close)!.props.style)).toMatchObject({
      backgroundColor: colors.nit.surface.onGlass,
    });
    jest.advanceTimersByTime(PRESSED_FEEDBACK_HOLD_MS - PRESSED_FEEDBACK_CHECKPOINT_MS);
    await holding;
    expect(StyleSheet.flatten(directButtonSurface(close)!.props.style)).toMatchObject({
      backgroundColor: 'transparent',
    });
  });

  it('closes when the user taps outside it', async () => {
    const onClose = jest.fn();
    await renderSheet(launch, onClose);

    // The backdrop is hidden from screen readers on purpose: they get the close button.
    await fireEvent.press(
      screen.getByTestId('event-sheet-backdrop', { includeHiddenElements: true }),
    );

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes with Escape on the web and the back button on Android', async () => {
    const onClose = jest.fn();
    await renderSheet(launch, onClose);

    screen.getByTestId('event-sheet').props.onRequestClose();

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('on wide screens is a panel beside the map, not a modal sheet', async () => {
    const onClose = jest.fn();
    await renderSheet(launch, onClose, true);

    expect(screen.getByTestId('event-sheet-side')).toBeTruthy();
    expect(screen.queryByTestId('event-sheet')).toBeNull();
    expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Tanca la fitxa' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('on wide web screens leaves Escape to a dialog open over the panel (TG-68)', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    let onKey: (event: { key: string }) => void = () => undefined;
    let dialog: object | null = null;
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        activeElement: null,
        addEventListener: (_type: string, listener: typeof onKey) => (onKey = listener),
        removeEventListener: jest.fn(),
        querySelector: (selector: string) => (selector === '[aria-modal="true"]' ? dialog : null),
      },
    });
    const onClose = jest.fn();
    await renderSheet(launch, onClose, true);

    // The photo in full (or its confirmation) is open: Escape closes that, not the panel.
    dialog = {};
    onKey({ key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();

    dialog = null;
    onKey({ key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    await cleanup();
    Reflect.deleteProperty(globalThis, 'document');
  });

  it('on wide screens the content fills the panel and scrolls, without a fixed maxHeight (TG-647)', async () => {
    await renderSheet(launch, jest.fn(), true);

    const [scroll] = screen.root!.queryAll((node) => node.type === 'RCTScrollView');
    const style = StyleSheet.flatten(scroll.props.style);
    expect(style.flex).toBe(1);
    expect(style.maxHeight).toBeUndefined();
  });

  it('on wide screens uses a bounded share of the available width beside the list or map (TG-866)', async () => {
    await renderSheet(launch, jest.fn(), true);

    const panel = StyleSheet.flatten(screen.getByTestId('event-sheet-side').props.style);
    expect(panel.width).toBe('50%');
    expect(panel.maxWidth).toBe(readingMaxWidth);
  });

  it('on phones caps the content of the sheet at a share of the screen, without filling it', async () => {
    await renderSheet(launch);

    const [scroll] = screen.root!.queryAll((node) => node.type === 'RCTScrollView');
    const style = StyleSheet.flatten(scroll.props.style);
    expect(style.maxHeight).toBeGreaterThan(0);
    expect(style.flex).toBeUndefined();
  });

  it('on wide screens keeps the top and bottom safe areas plus the spacing of the panel (TG-647)', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const legacy = { topInset: 80 };
    await render(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <EventSheet event={launch} onClose={jest.fn()} side {...legacy} />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );

    const panel = StyleSheet.flatten(screen.getByTestId('event-sheet-side').props.style);
    expect(panel.paddingTop).toBe(47 + 16);
    expect(panel.paddingBottom).toBe(34 + 16);
  });

  it('on wide screens shows nothing while no event is selected', async () => {
    await renderSheet(null, jest.fn(), true);

    expect(screen.queryByTestId('event-sheet-side')).toBeNull();
  });

  it('on wide screens takes the screen reader to the title when it opens', async () => {
    const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation();

    await renderSheet(launch, jest.fn(), true);

    expect(send).toHaveBeenCalledWith(expect.anything(), 'focus');
  });

  it('on wide screens on the web gives the focus back to where it was once closed', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const marker = { focus: jest.fn() };
    const realDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { activeElement: marker, addEventListener: jest.fn(), removeEventListener: jest.fn() },
    });
    try {
      const { unmount } = await renderSheet(launch, jest.fn(), true);
      expect(marker.focus).not.toHaveBeenCalled();

      await unmount();

      expect(marker.focus).toHaveBeenCalledTimes(1);
    } finally {
      if (realDocument) Object.defineProperty(globalThis, 'document', realDocument);
      else Reflect.deleteProperty(globalThis, 'document');
    }
  });

  it('on wide screens on the web gives the focus back to the last marker chosen', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const first = { focus: jest.fn() };
    const second = { focus: jest.fn() };
    const fakeDocument = {
      activeElement: first as unknown,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    };
    const realDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const sheet = (event: ClassifiedEvent) => (
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <EventSheet event={event} onClose={jest.fn()} side />
        </SafeAreaProvider>
      </QueryClientProvider>
    );
    try {
      const { rerender, unmount } = await render(sheet(launch));
      // The panel stays open while another marker is chosen on the map.
      fakeDocument.activeElement = second;
      await rerender(sheet(eclipse));
      expect(first.focus).not.toHaveBeenCalled();

      await unmount();

      expect(second.focus).toHaveBeenCalledTimes(1);
      expect(first.focus).not.toHaveBeenCalled();
    } finally {
      if (realDocument) Object.defineProperty(globalThis, 'document', realDocument);
      else Reflect.deleteProperty(globalThis, 'document');
    }
  });

  it('on wide screens closes with the back button, and stops listening once closed', async () => {
    const remove = jest.fn();
    let onBack: (() => unknown) | undefined;
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      onBack = handler as () => unknown;
      return { remove };
    });
    const onClose = jest.fn();
    const { unmount } = await renderSheet(launch, onClose, true);

    expect(onBack?.()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    await unmount();
    expect(remove).toHaveBeenCalled();
  });
});

describe('EventSheet header (TG-866)', () => {
  it('keeps the event heading layout and title styled (TG-866)', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    await renderSheet(leonids);

    const heading = screen.getByRole('header', { name: leonids.title });
    const headerStyle = StyleSheet.flatten(heading.parent?.parent?.props.style);
    const titleBlockStyle = StyleSheet.flatten(heading.parent?.props.style);
    const headingStyle = StyleSheet.flatten(heading.props.style);

    expect(headerStyle).toMatchObject({ flexDirection: 'row', gap: spacing.md });
    expect(titleBlockStyle).toMatchObject({ flex: 1, gap: spacing.xs });
    expect(headingStyle).toMatchObject({
      ...typography.title,
      color: colors.dia.text.primary,
    });
  });
});

// TG-957 (US TG-950): the new order of the summary, the same on the sheet and in the side panel.
describe('EventSheet layout of the summary (TG-957)', () => {
  const where = () => formatEventWhere(eclipse.location, i18n.t.bind(i18n), i18n.language);

  it.each([
    ['sheet', false],
    ['side panel', true],
  ])('puts the blocks in the order of the design on the %s', async (_, side) => {
    mockBest = { data: { post: makePost(1, { image_url: '/media/posts/best.jpg' }) } };
    await renderWith({ event: eclipse, side, onShowOutings: jest.fn() });

    const tree = JSON.stringify(screen.toJSON());
    const at = (text: string) => tree.indexOf(JSON.stringify(text));
    const order = [
      at(eclipse.title),
      at(i18n.t('posts.item.photo', { author: 'Ana' })),
      at('Inici'),
      at(where()),
      at(eclipse.summary),
      at('Més informació'),
      tree.indexOf('"event-posts-strip"'),
      tree.indexOf('"event-action-bar"'),
    ];
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
  });

  it('groups the start, the end and where it can be seen in a single block', async () => {
    await renderSheet(eclipse);

    const block = screen.getByText(where()).parent!;
    expect(within(block).getByText('Inici')).toBeTruthy();
    expect(within(block).getByText('Fi')).toBeTruthy();
  });

  it.each([
    ['sheet', false],
    ['side panel', true],
  ])('keeps the action bar out of the scroll, fixed at the bottom, on the %s', async (_, side) => {
    await renderWith({ event: launch, side, onShowOutings: jest.fn() });

    const [scroll] = screen.root!.queryAll((node) => node.type === 'RCTScrollView');
    expect(screen.getByTestId('event-action-bar')).toBeTruthy();
    expect(within(scroll).queryByTestId('event-action-bar')).toBeNull();
    // The row of photos does scroll with the content.
    expect(within(scroll).getByTestId('event-posts-strip')).toBeTruthy();
  });

  it('no longer has the old buttons nor the calendar button inside the summary', async () => {
    await renderWith({
      event: launch,
      onShowOutings: jest.fn(),
      onShowZones: jest.fn(),
      onShowDetails: jest.fn(),
    });

    for (const key of ['outings', 'zones', 'details', 'meetingPoints']) {
      expect(screen.queryByRole('button', { name: i18n.t(`events.sheet.${key}`) })).toBeNull();
    }
    expect(screen.queryByRole('button', { name: i18n.t('events.calendar.add') })).toBeNull();
  });
});

// The main photo: the best one of the event, only the image (TG-957).
describe('EventSheet main photo (TG-957)', () => {
  const photoLabel = (author: string) => i18n.t('posts.item.photo', { author });
  const withPhoto = (overrides: Record<string, unknown> = {}) => ({
    data: {
      post: makePost(1, { image_url: '/media/posts/best.jpg', votes_count: 3, ...overrides }),
    },
  });

  it.each([
    ['sheet', false],
    ['side panel', true],
  ])('shows the best photo as a big image with the author on the %s', async (_, side) => {
    mockBest = withPhoto();
    await renderWith({ event: launch, side });

    const image = screen.getByLabelText(photoLabel('Ana'));
    expect(image.props.source.uri).toMatch(/\/media\/posts\/best\.jpg$/);
    expect(image.props.source.uri).toMatch(/^https?:\/\//);
  });

  it('has rounded corners', async () => {
    mockBest = withPhoto();
    await renderSheet(launch);

    const style = StyleSheet.flatten(screen.getByLabelText(photoLabel('Ana')).props.style);
    expect(style.borderRadius).toBeGreaterThan(0);
  });

  it('is only the image: no title, no caption and no card of the best photo', async () => {
    mockBest = withPhoto();
    await renderSheet(launch);

    expect(screen.queryByText(i18n.t('posts.best.title'))).toBeNull();
    expect(
      screen.queryByText(i18n.t('posts.best.caption', { author: 'Ana', count: 3 })),
    ).toBeNull();
    expect(screen.queryByTestId('best-photo')).toBeNull();
  });

  it('names an author without a profile name with the generic name of the posts', async () => {
    mockBest = withPhoto({ author: { id: '01a1bd9a-0000-7000-8000-0000000000aa', name: null } });
    await renderSheet(launch);

    const author = i18n.t('posts.item.anonymous', { tag: '0000aa' });
    expect(screen.getByLabelText(photoLabel(author))).toBeTruthy();
  });

  it.each([
    ['there is no best photo yet', { data: { post: null } }],
    ['it is loading', {}],
    ['the best post has no image', { data: { post: makePost(1, { image_url: null }) } }],
    ['the image is not on our media path', withPhoto({ image_url: 'https://evil.test/a.jpg' })],
  ] as [string, MockBest][])('shows nothing when %s', async (_, best) => {
    mockBest = best;
    await renderSheet(launch);

    expect(screen.queryByLabelText(/^Foto de la publicació de/)).toBeNull();
  });

  it('says nothing when the best photo cannot be read: no notice and no retry', async () => {
    mockBest = { isError: true };
    await renderSheet(launch);

    expect(screen.queryByLabelText(/^Foto de la publicació de/)).toBeNull();
    expect(screen.queryByText(i18n.t('posts.best.error'))).toBeNull();
    expect(screen.queryByRole('button', { name: i18n.t('posts.best.retry') })).toBeNull();
    expect(screen.queryByTestId('best-photo-error')).toBeNull();
  });

  it('has no main photo for an outing', async () => {
    mockBest = withPhoto();
    await renderWith({ outing: myOuting });

    expect(screen.queryByLabelText(photoLabel('Ana'))).toBeNull();
  });
});

// The actions of the summary are the bar of TG-955; here only that it is wired (TG-957).
describe('EventSheet action bar (TG-957)', () => {
  const label = {
    chat: () => i18n.t('events.sheet.actionChat'),
    zones: () => i18n.t('events.sheet.actionZones'),
    outings: () => i18n.t('events.sheet.actionOutings'),
    details: () => i18n.t('events.sheet.actionDetails'),
  };

  it.each([
    ['sheet', false],
    ['side panel', true],
  ])('gives the id of the event to the four actions on the %s', async (_, side) => {
    const handlers = {
      onShowChat: jest.fn(),
      onShowZones: jest.fn(),
      onShowOutings: jest.fn(),
      onShowDetails: jest.fn(),
    };
    await renderWith({ event: eclipse, side, ...handlers });

    for (const [key, handler] of [
      ['chat', handlers.onShowChat],
      ['zones', handlers.onShowZones],
      ['outings', handlers.onShowOutings],
      ['details', handlers.onShowDetails],
    ] as const) {
      await fireEvent.press(screen.getByRole('button', { name: label[key]() }));
      expect(handler).toHaveBeenCalledTimes(1);
      expect(handler).toHaveBeenCalledWith(eclipse.id);
    }
  });

  it('only has the actions whose callback the screen gives', async () => {
    await renderWith({ event: launch, onShowChat: jest.fn() });

    expect(screen.getByRole('button', { name: label.chat() })).toBeTruthy();
    for (const key of ['zones', 'outings', 'details'] as const) {
      expect(screen.queryByRole('button', { name: label[key]() })).toBeNull();
    }
  });

  it('has the calendar action even without any callback', async () => {
    await renderSheet(launch);

    expect(
      screen.getByRole('button', { name: i18n.t('events.sheet.actionCalendar') }),
    ).toBeTruthy();
  });

  it('has no bar for an outing', async () => {
    await renderWith({
      outing: myOuting,
      onShowChat: jest.fn(),
      onShowZones: jest.fn(),
      onShowOutings: jest.fn(),
      onShowDetails: jest.fn(),
    });

    expect(screen.queryByTestId('event-action-bar')).toBeNull();
  });

  it('no longer takes a callback for the meeting points', () => {
    // @ts-expect-error The prop is gone: the meeting points are not reachable from the summary.
    const props: SheetProps = { event: null, onClose: jest.fn(), onShowMeetingPoints: jest.fn() };
    expect(props.event).toBeNull();
  });
});

// TG-646 criterion 3: the shell of the sheet (bottom sheet or side panel, Escape, focus, close
// button) shows an outing instead of an event.
describe('EventSheet with an outing (TG-646)', () => {
  async function renderOuting(
    outing: typeof myOuting | typeof otherOuting | null,
    { onClose = jest.fn(), side = false, onOpenOuting = jest.fn() } = {},
  ) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <EventSheet
            event={null}
            outing={outing}
            onClose={onClose}
            side={side}
            onOpenOuting={onOpenOuting}
          />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );
  }

  beforeEach(() => {
    mockEventTitle = undefined;
    mockCurrentUserId = undefined;
    mockPush.mockClear();
    mockOpenUserCard.mockClear();
  });

  it('opens the quick card of the organiser from their name (TG-62)', async () => {
    mockCurrentUserId = 'someone-else';
    await renderOuting(myOuting);

    await fireEvent.press(screen.getByRole('button', { name: myOuting.author.display_name }));

    expect(mockOpenUserCard).toHaveBeenCalledWith(
      { id: myOuting.author.id, name: myOuting.author.display_name },
      expect.anything(),
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('does not link the name when the organiser is me (TG-669)', async () => {
    mockCurrentUserId = myOuting.author.id;
    await renderOuting(myOuting);

    expect(screen.getByText(myOuting.author.display_name)).toBeTruthy();
    expect(screen.queryByRole('button', { name: myOuting.author.display_name })).toBeNull();
  });

  it('links an unknown organiser while it is not known who I am (TG-669)', async () => {
    await renderOuting(otherOuting);

    expect(screen.getByRole('button', { name: 'Una usuària de Perseida' })).toBeTruthy();
  });

  it('shows nothing without event nor outing', async () => {
    await renderOuting(null);

    expect(screen.queryByRole('header')).toBeNull();
  });

  it('shows the title, the start and the end of the outing', async () => {
    await renderOuting(myOuting);

    expect(screen.getByRole('header', { name: myOuting.title })).toBeTruthy();
    expect(screen.getByText('Inici')).toBeTruthy();
    expect(screen.getByText(formatEventDateTime(myOuting.starts_at, i18n.language))).toBeTruthy();
    expect(screen.getByText('Fi')).toBeTruthy();
    expect(screen.getByText(formatEventDateTime(myOuting.ends_at, i18n.language))).toBeTruthy();
  });

  it('shows who organises it, or says it is an anonymous user', async () => {
    const view = await renderOuting(myOuting);
    expect(screen.getByText(myOuting.author.display_name)).toBeTruthy();
    await view.unmount();

    await renderOuting(otherOuting);
    expect(screen.getByText('Una usuària de Perseida')).toBeTruthy();
  });

  it('shows the title of the event it is linked to', async () => {
    mockEventTitle = meteorShowerEvent.title;

    await renderOuting(myOuting);

    expect(screen.getByText(meteorShowerEvent.title)).toBeTruthy();
  });

  it('names the linked event with its own text when its title is not known (TG-646)', async () => {
    mockEventTitle = undefined;

    await renderOuting(myOuting);

    const own = i18n.t('events.outings.linkedEvent');
    expect(own).not.toBe('events.outings.linkedEvent');
    expect(screen.getByText(own)).toBeTruthy();
    expect(i18n.t('outings.form.linkedEvent')).not.toBe(own);
    expect(screen.queryByText(i18n.t('outings.form.linkedEvent'))).toBeNull();
  });

  it('has a button to the page of the outing that gives its id', async () => {
    const onOpenOuting = jest.fn();
    await renderOuting(myOuting, { onOpenOuting });

    await fireEvent.press(screen.getByRole('button', { name: i18n.t('events.outings.open') }));

    expect(i18n.t('events.outings.open')).not.toBe('events.outings.open');
    expect(onOpenOuting).toHaveBeenCalledWith(myOuting.id);
  });

  it('has no event buttons nor photos', async () => {
    await renderOuting(myOuting);

    expect(screen.queryByRole('button', { name: "Sortides d'aquest esdeveniment" })).toBeNull();
    expect(screen.queryByRole('header', { name: 'Publicacions' })).toBeNull();
    expect(screen.queryByRole('header', { name: 'Fotos de les últimes 24 h' })).toBeNull();
  });

  it('closes with its button and with the back gesture of the modal', async () => {
    const onClose = jest.fn();
    await renderOuting(myOuting, { onClose });

    await fireEvent.press(screen.getByRole('button', { name: 'Tanca la fitxa' }));
    screen.getByTestId('event-sheet').props.onRequestClose();

    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('on wide screens is a side panel that closes with the back button', async () => {
    const onClose = jest.fn();
    let onBack: () => unknown = () => false;
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
      onBack = handler as () => unknown;
      return { remove: jest.fn() };
    });

    await renderOuting(myOuting, { onClose, side: true });

    expect(screen.getByTestId('event-sheet-side')).toBeTruthy();
    expect(screen.getByRole('header', { name: myOuting.title })).toBeTruthy();
    expect(onBack()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
