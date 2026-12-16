import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { AccessibilityInfo, BackHandler, Platform, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { launchEvent, meteorShowerEvent } from '../../../../__mocks__/events';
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
import { classifyEvents } from '../classifyEvents';
import { formatEventDateTime } from '../formatEvent';
import { EventSheet } from './EventSheet';

// TG-964 (US TG-950): the summary of an event is a page (EventSummaryScreen), no longer this
// sheet. What is left here is the shell of an outing (TG-646): a bottom sheet on phones, a side
// panel on wide screens. The tests of the content of an event are in EventSummaryContent.test.tsx
// and EventSummaryContent.subscription.test.tsx.

// The title of the event of an outing comes from the events of the map: here it is a given.
let mockEventTitle: string | undefined;
jest.mock('../../outings/hooks/useEventTitle', () => ({ useEventTitle: () => mockEventTitle }));

let mockCurrentUserId: string | undefined;
jest.mock('../../auth/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ data: mockCurrentUserId ? { id: mockCurrentUserId } : undefined }),
}));
const mockPush = jest.fn();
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

const [launch] = classifyEvents([], [launchEvent]).all;

type SheetProps = Parameters<typeof EventSheet>[0];

/**
 * The sheet of an outing. The props are cast as a whole: TG-964 takes `event` out of them, and
 * the test that still gives one (the sheet must ignore it) has to compile before and after.
 */
function sheetProps(props: Partial<SheetProps> & { event?: unknown } = {}) {
  return { outing: null, onClose: jest.fn(), ...props } as SheetProps;
}

async function renderWith(props: Partial<SheetProps> & { event?: unknown } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <EventSheet {...sheetProps(props)} />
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

describe('EventSheet no longer serves events (TG-964)', () => {
  it.each([
    ['sheet', false],
    ['side panel', true],
  ])('shows nothing for an event on the %s: the summary of an event is a page', async (_, side) => {
    await renderWith({ event: launch, side });

    expect(screen.queryByRole('header')).toBeNull();
    expect(screen.queryByTestId('event-sheet-side')).toBeNull();
    expect(screen.queryByTestId('event-action-bar')).toBeNull();
    expect(screen.queryByRole('button', { name: i18n.t('events.sheet.close') })).toBeNull();
  });

  it('shows an outing even if an event is given with it', async () => {
    await renderWith({ event: launch, outing: myOuting });

    expect(screen.getByRole('header', { name: myOuting.title })).toBeTruthy();
    expect(screen.queryByRole('header', { name: launchEvent.title })).toBeNull();
  });

  it('shows nothing while no outing is selected', async () => {
    await renderWith();

    expect(screen.queryByRole('header')).toBeNull();
  });

  it('has no carousel of photos nor action bar for an outing (TG-957)', async () => {
    await renderWith({ outing: myOuting });

    expect(screen.queryByTestId('event-photo-carousel')).toBeNull();
    expect(screen.queryByTestId('event-action-bar')).toBeNull();
  });
});

// The shell of the sheet (close button, backdrop, Escape, focus), now only with an outing.
describe('EventSheet shell (outing)', () => {
  it('closes with its button', async () => {
    const onClose = jest.fn();
    await renderWith({ outing: myOuting, onClose });

    await fireEvent.press(screen.getByRole('button', { name: 'Tanca la fitxa' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is the opaque glass on Android, so the list behind never shows through the text (TG-833)', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderWith({ outing: myOuting });

    for (const panel of screen.getAllByTestId('glass-panel')) {
      expect(panel).toHaveStyle({ backgroundColor: colors.dia.surface.glassSolid });
    }
  });

  it('shows a visible keyboard focus ring on the close button (TG-866)', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    await renderWith({ outing: myOuting });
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
    await renderWith({ outing: myOuting });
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
    await renderWith({ outing: myOuting, onClose });

    // The backdrop is hidden from screen readers on purpose: they get the close button.
    await fireEvent.press(
      screen.getByTestId('event-sheet-backdrop', { includeHiddenElements: true }),
    );

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes with Escape on the web and the back button on Android', async () => {
    const onClose = jest.fn();
    await renderWith({ outing: myOuting, onClose });

    screen.getByTestId('event-sheet').props.onRequestClose();

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('on wide screens is a panel beside the map, not a modal sheet', async () => {
    const onClose = jest.fn();
    await renderWith({ outing: myOuting, onClose, side: true });

    expect(screen.getByTestId('event-sheet-side')).toBeTruthy();
    expect(screen.queryByTestId('event-sheet')).toBeNull();
    expect(screen.getByRole('header', { name: myOuting.title })).toBeTruthy();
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
    await renderWith({ outing: myOuting, onClose, side: true });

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
    await renderWith({ outing: myOuting, side: true });

    const [scroll] = screen.root!.queryAll((node) => node.type === 'RCTScrollView');
    const style = StyleSheet.flatten(scroll.props.style);
    expect(style.flex).toBe(1);
    expect(style.maxHeight).toBeUndefined();
  });

  it('on wide screens uses a bounded share of the available width beside the map (TG-866)', async () => {
    await renderWith({ outing: myOuting, side: true });

    const panel = StyleSheet.flatten(screen.getByTestId('event-sheet-side').props.style);
    expect(panel.width).toBe('50%');
    expect(panel.maxWidth).toBe(readingMaxWidth);
  });

  it('on phones caps the content of the sheet at a share of the screen, without filling it', async () => {
    await renderWith({ outing: myOuting });

    const [scroll] = screen.root!.queryAll((node) => node.type === 'RCTScrollView');
    const style = StyleSheet.flatten(scroll.props.style);
    expect(style.maxHeight).toBeGreaterThan(0);
    expect(style.flex).toBeUndefined();
  });

  it('on wide screens keeps the top and bottom safe areas plus the spacing of the panel (TG-647)', async () => {
    await renderWith({ outing: myOuting, side: true });

    const panel = StyleSheet.flatten(screen.getByTestId('event-sheet-side').props.style);
    expect(panel.paddingTop).toBe(47 + 16);
    expect(panel.paddingBottom).toBe(34 + 16);
  });

  it('on wide screens shows nothing while no outing is selected', async () => {
    await renderWith({ side: true });

    expect(screen.queryByTestId('event-sheet-side')).toBeNull();
  });

  it('on wide screens takes the screen reader to the title when it opens', async () => {
    const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation();

    await renderWith({ outing: myOuting, side: true });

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
      const { unmount } = await renderWith({ outing: myOuting, side: true });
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
    const sheet = (outing: SheetProps['outing']) => (
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <EventSheet {...sheetProps({ outing, side: true })} />
        </SafeAreaProvider>
      </QueryClientProvider>
    );
    try {
      const { rerender, unmount } = await render(sheet(myOuting));
      // The panel stays open while another marker is chosen on the map.
      fakeDocument.activeElement = second;
      await rerender(sheet(otherOuting));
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
    const { unmount } = await renderWith({ outing: myOuting, onClose, side: true });

    expect(onBack?.()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    await unmount();
    expect(remove).toHaveBeenCalled();
  });

  it('keeps the outing heading layout and title styled (TG-866)', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    await renderWith({ outing: myOuting });

    const heading = screen.getByRole('header', { name: myOuting.title });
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

// TG-646 criterion 3: the shell of the sheet shows an outing: its dates, its author, its event.
describe('EventSheet with an outing (TG-646)', () => {
  async function renderOuting(
    outing: typeof myOuting | typeof otherOuting | null,
    { onClose = jest.fn(), side = false, onOpenOuting = jest.fn() } = {},
  ) {
    return renderWith({ outing, onClose, side, onOpenOuting });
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
