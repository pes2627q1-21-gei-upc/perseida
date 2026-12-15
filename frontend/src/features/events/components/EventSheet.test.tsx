import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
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
import { makeStory } from '../../../../__mocks__/stories';
import { myOuting, otherOuting } from '../../../../__mocks__/outings';
import { AppError } from '../../../shared/errors';
import i18n from '../../../shared/i18n';
import {
  focusRingShadow,
  readingMaxWidth,
  spacing,
  touch,
  typography,
} from '../../../shared/theme';
import { colors } from '../../../shared/theme/colors';
import { postKeys } from '../../posts/hooks/usePosts';
import { storyKeys } from '../../stories/hooks/useStories';
import { exportEventCalendar } from '../api/calendar';
import { type ClassifiedEvent, classifyEvents } from '../classifyEvents';
import { formatEventDateTime } from '../formatEvent';
import { eventKeys } from '../hooks/useEvents';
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
jest.mock('../api/calendar');
// The best photo has its own tests. Here its request would fail for real and, if it did so in
// time, its notice would be one more announcement on iOS (flaky test in the CI).
jest.mock('../../posts/components/BestPhoto', () => ({ BestPhoto: () => null }));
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

  it('shows the title, the category and the start and end dates (criterion 3)', async () => {
    await renderSheet(launch);

    expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();
    expect(screen.getByText('Llançament')).toBeTruthy();
    expect(screen.getByText('Inici')).toBeTruthy();
    expect(
      screen.getByText(formatEventDateTime(launchEvent.starts_at, i18n.language)),
    ).toBeTruthy();
    expect(screen.getByText('Fi')).toBeTruthy();
    expect(screen.getByText(formatEventDateTime(launchEvent.ends_at, i18n.language))).toBeTruthy();
  });

  it('has the 24-hour photos of the event, before the posts (TG-68 criterion 10)', async () => {
    await renderSheet(launch);

    expect(screen.getAllByRole('header').map((header) => header.props.children)).toEqual([
      launch.title,
      'Fotos de les últimes 24 h',
      'Publicacions',
    ]);
  });

  it('ends with the community posts of the event (TG-628 criterion 7)', async () => {
    await renderSheet(launch);

    expect(screen.getByRole('header', { name: 'Publicacions' })).toBeTruthy();
    expect(screen.getByLabelText('La teva publicació')).toBeTruthy();
  });

  it('has a button to the outings of the event that opens them (TG-629)', async () => {
    const onShowOutings = jest.fn();
    await renderSheet(launch, jest.fn(), false, onShowOutings);

    await fireEvent.press(screen.getByRole('button', { name: "Sortides d'aquest esdeveniment" }));

    expect(onShowOutings).toHaveBeenCalledWith(launch.id);
  });

  it('has no button to the outings when the screen gives no way to open them', async () => {
    await renderSheet(launch);

    expect(screen.queryByRole('button', { name: "Sortides d'aquest esdeveniment" })).toBeNull();
  });

  it('adds the summary and where the event can be seen', async () => {
    await renderSheet(launch);

    expect(screen.getByText(launchEvent.summary)).toBeTruthy();
    expect(screen.getByText('28,56° N · 80,58° O')).toBeTruthy();
  });

  it('says when the event is happening now', async () => {
    await renderSheet(leonids);

    expect(screen.getByText('Actiu ara')).toBeTruthy();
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

describe('EventSheet visible actions (TG-866)', () => {
  it('keeps the event heading layout and text hierarchy styled (TG-866)', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    await renderSheet(leonids);

    const heading = screen.getByRole('header', { name: leonids.title });
    const headerStyle = StyleSheet.flatten(heading.parent?.parent?.props.style);
    const titleBlockStyle = StyleSheet.flatten(heading.parent?.props.style);
    const headingStyle = StyleSheet.flatten(heading.props.style);
    const categoryStyle = StyleSheet.flatten(
      screen.getByText(i18n.t('events.category.meteor_shower')).props.style,
    );
    const statusStyle = StyleSheet.flatten(
      screen.getByText(i18n.t('events.status.active')).props.style,
    );

    expect(headerStyle).toMatchObject({ flexDirection: 'row', gap: spacing.md });
    expect(titleBlockStyle).toMatchObject({ flex: 1, gap: spacing.xs });
    expect(headingStyle).toMatchObject({
      ...typography.title,
      color: colors.dia.text.primary,
    });
    expect(categoryStyle).toMatchObject({
      ...typography.caption,
      color: colors.dia.text.secondary,
    });
    expect(statusStyle).toMatchObject({
      ...typography.caption,
      color: colors.dia.text.primary,
    });
  });

  it.each([false, true])(
    'keeps calendar and event destination actions accessible and distinct on %s layout',
    async (side) => {
      jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await render(
        <QueryClientProvider client={client}>
          <SafeAreaProvider initialMetrics={SAFE_AREA}>
            <EventSheet
              event={launch}
              onClose={jest.fn()}
              side={side}
              onShowOutings={jest.fn()}
              onShowMeetingPoints={jest.fn()}
              onShowZones={jest.fn()}
              onShowDetails={jest.fn()}
            />
          </SafeAreaProvider>
        </QueryClientProvider>,
      );

      const labels = [
        i18n.t('events.calendar.add'),
        i18n.t('events.sheet.outings'),
        i18n.t('events.sheet.meetingPoints'),
        i18n.t('events.sheet.zones'),
        i18n.t('events.sheet.details'),
      ];
      for (const label of labels) {
        const button = screen.getByRole('button', { name: label });
        const surface = directButtonSurface(button);
        expect(surface).toBeDefined();
        const style = StyleSheet.flatten(surface!.props.style);
        expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(touch.min);
        expect(style.minHeight).toBeGreaterThanOrEqual(touch.min);
        expect(style.backgroundColor).toBe(colors.dia.surface.onGlass);
        expect(style.borderColor).toBe(colors.dia.text.primary);
      }
    },
  );

  it('keeps visible pressed feedback on the filled action buttons (TG-866)', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <EventSheet event={launch} onClose={jest.fn()} onShowOutings={jest.fn()} />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );

    const label = i18n.t('events.sheet.outings');
    const button = screen.getByRole('button', { name: label });
    const surface = () => directButtonSurface(screen.getByRole('button', { name: label }));
    const opacity = () => StyleSheet.flatten(surface()!.props.style).opacity;
    expect(surface()).toBeDefined();
    expect(opacity()).toBe(1);
    jest.useFakeTimers();

    let holdStarted!: () => void;
    const started = new Promise<void>((resolve) => (holdStarted = resolve));
    const holding = pausedLongPressUser(holdStarted).longPress(button, {
      duration: PRESSED_FEEDBACK_HOLD_MS,
    });
    await started;
    expect(opacity()).toBe(0.8);
    jest.advanceTimersByTime(PRESSED_FEEDBACK_HOLD_MS - PRESSED_FEEDBACK_CHECKPOINT_MS);
    await holding;
    expect(opacity()).toBe(1);
  });
});

// TG-352 criterion 4: from the summary of an event to the places recommended for it.
describe('EventSheet meeting points (TG-352)', () => {
  const label = () => i18n.t('events.sheet.meetingPoints');

  async function renderWith(props: {
    event?: ClassifiedEvent | null;
    outing?: typeof myOuting | null;
    onShowMeetingPoints?: (eventId: string) => void;
    side?: boolean;
  }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <EventSheet
            event={props.event ?? null}
            outing={props.outing ?? null}
            onClose={jest.fn()}
            side={props.side}
            onShowMeetingPoints={props.onShowMeetingPoints}
          />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );
  }

  it('has its own text for the button', () => {
    expect(label()).not.toBe('events.sheet.meetingPoints');
    expect(label()).not.toBe(i18n.t('events.sheet.outings'));
  });

  it('has a button to the meeting points of the event that gives its id', async () => {
    const onShowMeetingPoints = jest.fn();
    await renderWith({ event: launch, onShowMeetingPoints });

    await fireEvent.press(screen.getByRole('button', { name: label() }));

    expect(onShowMeetingPoints).toHaveBeenCalledTimes(1);
    expect(onShowMeetingPoints).toHaveBeenCalledWith(launch.id);
  });

  it('has the button on wide screens too', async () => {
    const onShowMeetingPoints = jest.fn();
    await renderWith({ event: eclipse, onShowMeetingPoints, side: true });

    await fireEvent.press(screen.getByRole('button', { name: label() }));

    expect(onShowMeetingPoints).toHaveBeenCalledWith(eclipse.id);
  });

  it('has no button when the screen gives no way to open them', async () => {
    await renderWith({ event: launch });

    expect(screen.queryByRole('button', { name: label() })).toBeNull();
  });

  it('has no button for an outing', async () => {
    await renderWith({ outing: myOuting, onShowMeetingPoints: jest.fn() });

    expect(screen.queryByRole('button', { name: label() })).toBeNull();
  });
});

// TG-72: from the summary of an event to the zones recommended to observe it.
describe('EventSheet zones (TG-72)', () => {
  const label = () => i18n.t('events.sheet.zones');

  async function renderWith(props: {
    event?: ClassifiedEvent | null;
    outing?: typeof myOuting | null;
    onShowZones?: (eventId: string) => void;
    side?: boolean;
  }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <EventSheet
            event={props.event ?? null}
            outing={props.outing ?? null}
            onClose={jest.fn()}
            side={props.side}
            onShowZones={props.onShowZones}
          />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );
  }

  it('has its own text for the button', () => {
    expect(label()).not.toBe('events.sheet.zones');
    expect(label()).not.toBe(i18n.t('events.sheet.meetingPoints'));
    expect(label()).not.toBe(i18n.t('events.sheet.outings'));
  });

  it('has a button to the zones of the event that gives its id', async () => {
    const onShowZones = jest.fn();
    await renderWith({ event: launch, onShowZones });

    await fireEvent.press(screen.getByRole('button', { name: label() }));

    expect(onShowZones).toHaveBeenCalledTimes(1);
    expect(onShowZones).toHaveBeenCalledWith(launch.id);
  });

  it('has the button on wide screens too', async () => {
    const onShowZones = jest.fn();
    await renderWith({ event: eclipse, onShowZones, side: true });

    await fireEvent.press(screen.getByRole('button', { name: label() }));

    expect(onShowZones).toHaveBeenCalledWith(eclipse.id);
  });

  it('has no button when the screen gives no way to open them', async () => {
    await renderWith({ event: launch });

    expect(screen.queryByRole('button', { name: label() })).toBeNull();
  });

  it('has no button for an outing', async () => {
    await renderWith({ outing: myOuting, onShowZones: jest.fn() });

    expect(screen.queryByRole('button', { name: label() })).toBeNull();
  });
});

// TG-55: from the summary of an event to its technical sheet.
describe('EventSheet technical sheet button (TG-55)', () => {
  const label = () => i18n.t('events.sheet.details');

  async function renderWith(props: {
    event?: ClassifiedEvent | null;
    outing?: typeof myOuting | null;
    onShowDetails?: (eventId: string) => void;
    side?: boolean;
  }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <EventSheet
            event={props.event ?? null}
            outing={props.outing ?? null}
            onClose={jest.fn()}
            side={props.side}
            onShowDetails={props.onShowDetails}
          />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );
  }

  it('has its own text for the button', () => {
    expect(label()).not.toBe('events.sheet.details');
    expect(label()).not.toBe(i18n.t('events.sheet.zones'));
  });

  it('has a button that gives the id of the event', async () => {
    const onShowDetails = jest.fn();
    await renderWith({ event: launch, onShowDetails });

    await fireEvent.press(screen.getByRole('button', { name: label() }));

    expect(onShowDetails).toHaveBeenCalledTimes(1);
    expect(onShowDetails).toHaveBeenCalledWith(launch.id);
  });

  it('has the button on wide screens too', async () => {
    const onShowDetails = jest.fn();
    await renderWith({ event: eclipse, onShowDetails, side: true });

    await fireEvent.press(screen.getByRole('button', { name: label() }));

    expect(onShowDetails).toHaveBeenCalledWith(eclipse.id);
  });

  it('has no button when the screen gives no way to open it', async () => {
    await renderWith({ event: launch });

    expect(screen.queryByRole('button', { name: label() })).toBeNull();
  });

  it('has no button for an outing', async () => {
    await renderWith({ outing: myOuting, onShowDetails: jest.fn() });

    expect(screen.queryByRole('button', { name: label() })).toBeNull();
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

  it('has no event buttons nor community posts', async () => {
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

// TG-76: from the summary of an event to the calendar of the phone (the .ics).
describe('EventSheet add to calendar (TG-76)', () => {
  const exportMock = jest.mocked(exportEventCalendar);
  const label = () => i18n.t('events.calendar.add');
  const preparing = () => i18n.t('events.calendar.preparing');
  const retryLabel = () => i18n.t('events.calendar.retry');
  const networkError = () =>
    new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true });
  const notFound = () =>
    new AppError({ kind: 'http', code: 'EVENT_NOT_FOUND', status: 404, retryable: false });

  beforeEach(() => {
    exportMock.mockReset();
    exportMock.mockResolvedValue(undefined);
    // The announce is already a jest.fn() of the setup: only its calls are cleared.
    jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
  });

  async function renderWith(
    event: ClassifiedEvent,
    props: { onClose?: () => void; side?: boolean } = {},
  ) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // The star of the sheet asks for the subscriptions: without a session it would announce
    // INVALID_SESSION at any moment and mix with the announcements of the calendar (review #246).
    client.setQueryData(eventKeys.subscriptions(), []);
    // The same for the 24-hour photos (TG-68): one, already loaded, so they announce nothing.
    client.setQueryDefaults(storyKeys.all, { staleTime: Infinity });
    client.setQueryData(storyKeys.list(event.id), [makeStory(1)]);
    // And the best photo (TG-67): none yet. Without it, its failed request announces an error
    // whenever it lands before the assertion.
    client.setQueryDefaults(postKeys.best(event.id), { staleTime: Infinity });
    client.setQueryData(postKeys.best(event.id), { post: null });
    const sheet = (shown: ClassifiedEvent) => (
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <EventSheet event={shown} onClose={props.onClose ?? jest.fn()} side={props.side} />
        </SafeAreaProvider>
      </QueryClientProvider>
    );
    const view = await render(sheet(event));
    return { ...view, show: (next: ClassifiedEvent) => view.rerender(sheet(next)) };
  }

  const addButton = () => screen.getByRole('button', { name: label() });

  it('has the button on the summary of an event, on phones and on wide screens', async () => {
    const phone = await renderWith(launch);
    expect(addButton()).toBeTruthy();
    await phone.unmount();

    await renderWith(launch, { side: true });
    expect(addButton()).toBeTruthy();
  });

  it('has the button for an event that has already ended too', async () => {
    const ended = { ...launch, status: 'ended' } as unknown as ClassifiedEvent;
    await renderWith(ended);

    expect(addButton()).toBeTruthy();
  });

  it('has the button without any callback from the screen', async () => {
    await renderWith(eclipse);

    expect(addButton()).toBeTruthy();
  });

  it('comes after the source link and before the buttons of the outings', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <EventSheet event={eclipse} onClose={jest.fn()} onShowOutings={jest.fn()} />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );

    const order = screen
      .getAllByRole('link')
      .concat(screen.getAllByRole('button'))
      .map((node) => node.props.accessibilityLabel);
    const at = (name: string) => order.indexOf(name);
    expect(at('Més informació')).toBeGreaterThanOrEqual(0);
    expect(at(label())).toBeGreaterThan(at('Més informació'));
    expect(at("Sortides d'aquest esdeveniment")).toBeGreaterThan(at(label()));
  });

  it('has a touch target of at least 48 pt', async () => {
    await renderWith(launch);

    const style = StyleSheet.flatten(
      typeof addButton().props.style === 'function'
        ? addButton().props.style({ pressed: false })
        : addButton().props.style,
    );
    expect(style.minHeight).toBeGreaterThanOrEqual(48);
  });

  it('exports the calendar of the event when it is pressed', async () => {
    await renderWith(launch);

    await fireEvent.press(addButton());

    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1));
    expect(exportMock.mock.calls[0][0]).toBe(launch.id);
  });

  it('shows no error and no message after a successful export', async () => {
    const onClose = jest.fn();
    await renderWith(launch, { onClose });

    await fireEvent.press(addButton());

    await waitFor(() => expect(exportMock).toHaveBeenCalled());
    expect(await screen.findByRole('button', { name: label() })).toBeTruthy();
    expect(screen.queryByText(i18n.t('errors.NETWORK_ERROR'))).toBeNull();
    expect(screen.queryByText(preparing())).toBeNull();
    expect(screen.queryByRole('button', { name: retryLabel() })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says it is preparing while the export lasts, busy, and ignores a second press', async () => {
    let finish: () => void = () => undefined;
    exportMock.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
    await renderWith(launch);

    await fireEvent.press(addButton());

    const busy = await screen.findByRole('button', { name: preparing() });
    expect(busy.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    expect(screen.queryByRole('button', { name: label() })).toBeNull();

    await fireEvent.press(busy);
    expect(exportMock).toHaveBeenCalledTimes(1);

    await act(async () => finish());
    expect(await screen.findByRole('button', { name: label() })).toBeTruthy();
    expect(screen.queryByText(preparing())).toBeNull();
  });

  it.each([
    ['NETWORK_ERROR', networkError, true],
    ['EVENT_NOT_FOUND', notFound, false],
    [
      'SHARING_UNAVAILABLE',
      () => new AppError({ kind: 'http', code: 'SHARING_UNAVAILABLE', retryable: false }),
      false,
    ],
    [
      'SHARE_FAILED',
      () => new AppError({ kind: 'http', code: 'SHARE_FAILED', status: 0, retryable: true }),
      true,
    ],
  ])(
    'shows the text of %s in a live region without closing the sheet',
    async (code, make, retryable) => {
      exportMock.mockRejectedValue(make());
      const onClose = jest.fn();
      await renderWith(launch, { onClose });

      await fireEvent.press(addButton());

      expect(i18n.t(`errors.${code}`)).not.toBe(`errors.${code}`);
      const alert = await screen.findByText(i18n.t(`errors.${code}`));
      expect(alert.props.accessibilityRole).toBe('alert');
      expect(alert.props.accessibilityLiveRegion).toBe('polite');
      expect(!!screen.queryByRole('button', { name: retryLabel() })).toBe(retryable);
      expect(onClose).not.toHaveBeenCalled();
      // The sheet keeps working: the button is back and the close button still closes it.
      expect(screen.getByRole('button', { name: label() })).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Tanca la fitxa' }));
      expect(onClose).toHaveBeenCalledTimes(1);
    },
  );

  it('announces the error on iOS', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    exportMock.mockRejectedValue(notFound());
    await renderWith(launch);

    await fireEvent.press(addButton());

    await screen.findByText(i18n.t('errors.EVENT_NOT_FOUND'));
    expect(announce).toHaveBeenCalledWith(i18n.t('errors.EVENT_NOT_FOUND'));
  });

  it('does not announce anything before there is an error', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderWith(launch);

    expect(announce).not.toHaveBeenCalled();
  });

  it('exports again when the retry is pressed, and the error goes away on success', async () => {
    exportMock.mockRejectedValueOnce(networkError());
    await renderWith(launch);
    await fireEvent.press(addButton());
    await fireEvent.press(await screen.findByRole('button', { name: retryLabel() }));

    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(2));
    expect(exportMock.mock.calls[1][0]).toBe(launch.id);
    await waitFor(() => expect(screen.queryByText(i18n.t('errors.NETWORK_ERROR'))).toBeNull());
    expect(screen.queryByRole('button', { name: retryLabel() })).toBeNull();
  });

  // WCAG 2.4.3: the retry button that was pressed keeps the focus, so it must not unmount.
  it('keeps the retry button on screen, busy and ignoring taps, while the retry runs', async () => {
    exportMock.mockRejectedValueOnce(networkError());
    exportMock.mockReturnValueOnce(new Promise<void>(() => undefined));
    await renderWith(launch);
    await fireEvent.press(addButton());
    await fireEvent.press(await screen.findByRole('button', { name: retryLabel() }));

    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(2));
    // The call starts before React paints the busy state: wait for the state, not for the call.
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: retryLabel() }).props.accessibilityState,
      ).toMatchObject({ busy: true, disabled: true }),
    );
    await fireEvent.press(screen.getByRole('button', { name: retryLabel() }));
    expect(exportMock).toHaveBeenCalledTimes(2);
  });

  it('keeps showing the error when the retry fails again', async () => {
    exportMock.mockRejectedValue(networkError());
    await renderWith(launch);
    await fireEvent.press(addButton());
    await fireEvent.press(await screen.findByRole('button', { name: retryLabel() }));

    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(i18n.t('errors.NETWORK_ERROR'))).toBeTruthy();
  });

  it('does not carry the error of an event to another one while the panel stays open', async () => {
    exportMock.mockRejectedValue(notFound());
    const view = await renderWith(launch, { side: true });
    await fireEvent.press(addButton());
    await screen.findByText(i18n.t('errors.EVENT_NOT_FOUND'));

    await view.show(eclipse);

    expect(screen.getByRole('header', { name: solarEvent.title })).toBeTruthy();
    expect(screen.queryByText(i18n.t('errors.EVENT_NOT_FOUND'))).toBeNull();
    expect(screen.queryByRole('button', { name: retryLabel() })).toBeNull();
    expect(addButton()).toBeTruthy();
  });

  it('has no button on the summary of an outing', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <EventSheet event={null} outing={myOuting} onClose={jest.fn()} />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );

    expect(screen.queryByRole('button', { name: label() })).toBeNull();
  });
});
