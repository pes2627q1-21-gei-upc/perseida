import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { launchEvent } from '../../../../__mocks__/events';
import { AppError } from '../../../shared/errors';
import i18n from '../../../shared/i18n';
import { buildTheme, readingMaxWidth } from '../../../shared/theme';
import { classifyEvents } from '../classifyEvents';
import { EventSummaryScreen } from './EventSummaryScreen';

const theme = buildTheme('dia');

// TG-964 (US TG-950): the summary of an event is a full page, the same on phones and wide screens,
// over the opaque sky and with a top bar like the technical sheet (EventDetailsScreen). The event
// comes from useEventSummary; the content is EventSummaryContent (tested on its own).
const mockRouter = {
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
  replace: jest.fn(),
  push: jest.fn(),
};
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

type Summary =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'ready'; event: ReturnType<typeof classifyEvents>['all'][number] }
  | { status: 'error'; error: AppError; refetch: () => void };
let mockSummary: Summary;
const mockUseEventSummary = jest.fn<Summary, [string]>(() => mockSummary);
jest.mock('../hooks/useEventSummary', () => ({
  useEventSummary: (id: string) => mockUseEventSummary(id),
}));

const mockFocus = jest.fn();
jest.mock('../details/useFocusOnWeb', () => ({
  useFocusOnWeb: (...args: unknown[]) => mockFocus(...args),
}));

// The content has its own tests: here it shows the event and exposes what the page gives it.
let mockContentProps: Record<string, unknown> = {};
jest.mock('./EventSummaryContent', () => ({
  EventSummaryContent: (props: {
    event: { id: string; title: string };
    onShowChat?: (id: string) => void;
    onShowZones?: (id: string) => void;
    onShowOutings?: (id: string) => void;
    onShowDetails?: (id: string) => void;
  }) => {
    const {
      Pressable,
      Text: Label,
      View,
    } = jest.requireActual<typeof import('react-native')>('react-native');
    mockContentProps = props;
    return (
      <View testID="event-summary-content">
        <Label>{props.event.title}</Label>
        {(['Chat', 'Zones', 'Outings', 'Details'] as const).map((name) => (
          <Pressable
            key={name}
            accessibilityRole="button"
            accessibilityLabel={`go-${name}`}
            onPress={() => props[`onShow${name}`]?.(props.event.id)}
          />
        ))}
      </View>
    );
  },
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const t = (key: string) => i18n.t(key);
const [launch] = classifyEvents([], [launchEvent]).all;
const NETWORK = new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true });

async function open(eventId = launch.id) {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <EventSummaryScreen eventId={eventId} />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockContentProps = {};
  mockSummary = { status: 'ready', event: launch };
});

describe('EventSummaryScreen: the page (TG-964)', () => {
  it('asks for the summary of the event of the route', async () => {
    await open('abc');

    expect(mockUseEventSummary).toHaveBeenCalledWith('abc');
  });

  it('shows the content of the event in a page of its own, not in a sheet', async () => {
    await open();

    expect(screen.getByTestId('event-summary-content')).toBeOnTheScreen();
    expect(screen.getByText(launch.title)).toBeOnTheScreen();
    expect(mockContentProps.event).toBe(launch);
    expect(screen.queryByTestId('event-sheet')).toBeNull();
    expect(screen.queryByTestId('event-sheet-side')).toBeNull();
  });

  it('has a top bar with the way back and the title of the page', async () => {
    await open();

    expect(screen.getByTestId('event-summary-top-bar')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: t('common.back') })).toBeOnTheScreen();
    // A text of its own in the three languages (locales.test.ts checks they have the same keys).
    const title = t('events.summary.title');
    expect(title).not.toBe('events.summary.title');
    expect(screen.getByRole('header', { name: title })).toBeOnTheScreen();
  });

  it('goes back from the bar: the arrow is what closes the page', async () => {
    await open();

    await fireEvent.press(screen.getByRole('button', { name: t('common.back') }));

    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('goes home when it was opened from a link and there is nowhere to go back to', async () => {
    mockRouter.canGoBack.mockReturnValueOnce(false);
    await open();

    await fireEvent.press(screen.getByRole('button', { name: t('common.back') }));

    expect(mockRouter.replace).toHaveBeenCalledWith('/');
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('centres the content in the reading column, the same on phones and wide screens', async () => {
    await open();

    const column = StyleSheet.flatten(screen.getByTestId('event-summary-column').props.style);
    expect(column).toMatchObject({ width: '100%', maxWidth: readingMaxWidth, alignSelf: 'center' });
    expect(screen.getByTestId('event-summary-column')).toContainElement(
      screen.getByTestId('event-summary-content'),
    );
  });

  it('puts the content on a glass card, the same as the page of an outing', async () => {
    await open();

    expect(screen.getByTestId('glass-panel')).toContainElement(
      screen.getByTestId('event-summary-content'),
    );
  });

  it('shows the actions on a solid rounded bar, like the actions of an outing', async () => {
    await open();

    const bar = StyleSheet.flatten(screen.getByTestId('event-action-bar').props.style);
    expect(bar).toMatchObject({
      borderRadius: theme.radii.lg,
      backgroundColor: theme.colors.surface.glassSolid,
    });
  });

  it('gives the title of the content to the focus of the web, once the event is there', async () => {
    await open();

    expect(mockFocus).toHaveBeenLastCalledWith(mockContentProps.titleRef, true);
    expect(mockContentProps.titleRef).toBeDefined();
  });
});

describe('EventSummaryScreen: the buttons of the action bar (TG-964)', () => {
  it.each([
    ['go-Chat', `/chat/${launchEvent.id}`],
    ['go-Zones', `/zones/${launchEvent.id}`],
    ['go-Details', `/events/${launchEvent.id}`],
    ['go-Outings', { pathname: '/outings', params: { eventId: launchEvent.id } }],
  ])('%s navigates as the sheet did', async (name, target) => {
    await open();

    await fireEvent.press(screen.getByRole('button', { name }));

    expect(mockRouter.push).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).toHaveBeenCalledWith(target);
  });

  it('gives the content no way to close: it is not a sheet', async () => {
    await open();

    expect(mockContentProps).not.toHaveProperty('onClose');
  });
});

describe('EventSummaryScreen: states (TG-964)', () => {
  it('while the events of the map load, keeps the way back and says it is loading', async () => {
    mockSummary = { status: 'loading' };
    await open();

    expect(screen.getByLabelText(t('events.loading'))).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: t('common.back') })).toBeOnTheScreen();
    expect(screen.queryByTestId('event-summary-content')).toBeNull();
    expect(mockFocus).toHaveBeenLastCalledWith(expect.anything(), false);
  });

  it('says EVENT_NOT_FOUND, with no retry that could not help, and keeps the way back', async () => {
    mockSummary = { status: 'missing' };
    await open();

    expect(screen.getByText(t('errors.EVENT_NOT_FOUND'))).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: t('events.retry') })).toBeNull();
    expect(screen.getByRole('button', { name: t('common.back') })).toBeOnTheScreen();
    expect(screen.queryByTestId('event-summary-content')).toBeNull();
    expect(mockFocus).toHaveBeenLastCalledWith(expect.anything(), false);
  });

  it('shows the message of the error and a retry when it is transient', async () => {
    const refetch = jest.fn();
    mockSummary = { status: 'error', error: NETWORK, refetch };
    await open();

    expect(screen.getByText(t('errors.NETWORK_ERROR'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: t('events.retry') }));

    expect(refetch).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: t('common.back') })).toBeOnTheScreen();
  });

  it('offers no retry when the error is not transient', async () => {
    mockSummary = {
      status: 'error',
      error: new AppError({ kind: 'http', code: 'INTERNAL_ERROR', status: 400, retryable: false }),
      refetch: jest.fn(),
    };
    await open();

    expect(screen.queryByRole('button', { name: t('events.retry') })).toBeNull();
  });
});
