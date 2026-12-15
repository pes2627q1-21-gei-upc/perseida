import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, Platform, StyleSheet } from 'react-native';

import { AppError } from '../../../shared/errors';
import i18n from '../../../shared/i18n';
import { focusRingShadow, touch } from '../../../shared/theme';
import { colors } from '../../../shared/theme/colors';
import { exportEventCalendar } from '../api/calendar';
import { EventActionBar } from './EventActionBar';

// Every phosphor icon renders a marker with its name, so the test can tell which one each action
// uses (the chat one must be the one of the Chats tab of the navigation).
jest.mock('phosphor-react-native', () => {
  const { View } = jest.requireActual('react-native');
  const { createElement } = jest.requireActual('react');
  return new Proxy(
    { __esModule: true },
    {
      get: (target, name) =>
        typeof name === 'string' && /^[A-Z]/.test(name)
          ? () => createElement(View, { testID: `icon-${name}` })
          : Reflect.get(target, name),
    },
  );
});
jest.mock('../api/calendar');

// TG-955 (US TG-950): the summary of an event ends in a bar of five actions, each with its icon
// and its visible label: Chat, Calendar, Zones, Outings and Technical sheet.
const EVENT_ID = 'event-1';
const exportMock = jest.mocked(exportEventCalendar);
const networkError = () =>
  new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true });
const notFound = () =>
  new AppError({ kind: 'http', code: 'EVENT_NOT_FOUND', status: 404, retryable: false });

const label = {
  chat: () => i18n.t('events.sheet.chat'),
  calendar: () => i18n.t('events.sheet.calendar'),
  zones: () => i18n.t('events.sheet.zones'),
  outings: () => i18n.t('events.sheet.outings'),
  details: () => i18n.t('events.sheet.details'),
  preparing: () => i18n.t('events.calendar.preparing'),
  retry: () => i18n.t('events.calendar.retry'),
};

type Handlers = {
  onShowChat?: (eventId: string) => void;
  onShowZones?: (eventId: string) => void;
  onShowOutings?: (eventId: string) => void;
  onShowDetails?: (eventId: string) => void;
};

function allHandlers() {
  return {
    onShowChat: jest.fn(),
    onShowZones: jest.fn(),
    onShowOutings: jest.fn(),
    onShowDetails: jest.fn(),
  };
}

async function renderBar(handlers: Handlers = allHandlers()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <EventActionBar eventId={EVENT_ID} {...handlers} />
    </QueryClientProvider>,
  );
}

const bar = () => screen.getByTestId('event-action-bar');
const calendarButton = () => screen.getByRole('button', { name: label.calendar() });

beforeEach(() => {
  exportMock.mockReset();
  exportMock.mockResolvedValue(undefined);
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('EventActionBar (TG-955)', () => {
  it('has the five translated labels of the actions defined', () => {
    for (const key of ['chat', 'calendar', 'zones', 'outings', 'details']) {
      expect(i18n.t(`events.sheet.${key}`)).not.toBe(`events.sheet.${key}`);
    }
  });

  it('shows five buttons in a row: Chat, Calendar, Zones, Outings, Technical sheet', async () => {
    await renderBar();

    const buttons = within(bar()).getAllByRole('button');
    expect(buttons.map((b) => b.props.accessibilityLabel)).toEqual([
      label.chat(),
      label.calendar(),
      label.zones(),
      label.outings(),
      label.details(),
    ]);
    expect(StyleSheet.flatten(bar().props.style).flexDirection).toBe('row');
  });

  it('shows the label of every action as visible text', async () => {
    await renderBar();

    for (const text of [label.chat, label.calendar, label.zones, label.outings, label.details]) {
      expect(within(bar()).getByText(text())).toBeVisible();
    }
  });

  it('has no meeting points action: Outings covers it', async () => {
    await renderBar();

    expect(screen.queryByText(i18n.t('events.sheet.meetingPoints'))).toBeNull();
    expect(screen.queryByRole('button', { name: i18n.t('events.sheet.meetingPoints') })).toBeNull();
  });

  it('puts an icon on every action, the Chats one of the navigation for the chat', async () => {
    await renderBar();

    const iconOf = (name: string) =>
      within(screen.getByRole('button', { name })).getAllByTestId(/^icon-/)[0].props.testID;
    expect(iconOf(label.chat())).toBe('icon-Chats');
    expect(iconOf(label.calendar())).toBe('icon-CalendarBlank');
    expect(iconOf(label.zones())).toBe('icon-Binoculars');
    expect(iconOf(label.outings())).toBe('icon-UsersThree');
    expect(iconOf(label.details())).toBe('icon-FileText');
  });

  it.each([
    ['onShowChat', label.chat],
    ['onShowZones', label.zones],
    ['onShowOutings', label.outings],
    ['onShowDetails', label.details],
  ] as const)('%s is called with the id of the event, and only that one', async (name, text) => {
    const handlers = allHandlers();
    await renderBar(handlers);

    await fireEvent.press(screen.getByRole('button', { name: text() }));

    expect(handlers[name]).toHaveBeenCalledTimes(1);
    expect(handlers[name]).toHaveBeenCalledWith(EVENT_ID);
    for (const [other, handler] of Object.entries(handlers)) {
      if (other !== name) expect(handler).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['onShowChat', label.chat],
    ['onShowZones', label.zones],
    ['onShowOutings', label.outings],
    ['onShowDetails', label.details],
  ] as const)(
    'does not show the action of %s when its callback is not given',
    async (name, text) => {
      const rest = allHandlers();
      delete rest[name];
      await renderBar(rest);

      expect(screen.queryByRole('button', { name: text() })).toBeNull();
      expect(screen.queryByText(text())).toBeNull();
      // The others, and the calendar (which needs no callback), are still there.
      expect(within(bar()).getAllByRole('button')).toHaveLength(4);
      expect(calendarButton()).toBeTruthy();
    },
  );

  it('shows only the calendar when no callback is given', async () => {
    await renderBar({});

    expect(within(bar()).getAllByRole('button')).toHaveLength(1);
    expect(calendarButton()).toBeTruthy();
  });

  describe('accessibility (WCAG 2.2 AA)', () => {
    it('has an accessible name that starts with the visible text (2.5.3)', async () => {
      await renderBar();

      for (const button of within(bar()).getAllByRole('button')) {
        const name: string = button.props.accessibilityLabel;
        expect(within(button).getByText(name)).toBeTruthy();
      }
    });

    it('has a touch target of at least the minimum on every action (2.5.8)', async () => {
      await renderBar();

      for (const button of within(bar()).getAllByRole('button')) {
        const style = StyleSheet.flatten(
          typeof button.props.style === 'function'
            ? button.props.style({ pressed: false })
            : button.props.style,
        );
        expect(style.minHeight ?? style.height).toBeGreaterThanOrEqual(touch.min);
        expect(style.minWidth ?? style.width ?? touch.min).toBeGreaterThanOrEqual(touch.min);
      }
    });

    it('shows the focus ring on the focused action only (2.4.7)', async () => {
      await renderBar();
      const ring = focusRingShadow(colors.dia.focusRing);
      const rings = () => JSON.stringify(screen.toJSON()).split(ring).length - 1;
      expect(rings()).toBe(0);

      await fireEvent(screen.getByRole('button', { name: label.zones() }), 'focus');
      expect(rings()).toBe(1);

      await fireEvent(screen.getByRole('button', { name: label.zones() }), 'blur');
      expect(rings()).toBe(0);
    });
  });

  describe('calendar', () => {
    it('exports the calendar of the event when it is pressed', async () => {
      await renderBar();

      await fireEvent.press(calendarButton());

      await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1));
      expect(exportMock.mock.calls[0][0]).toBe(EVENT_ID);
    });

    it('works without any callback and calls none of the others', async () => {
      const handlers = allHandlers();
      await renderBar(handlers);

      await fireEvent.press(calendarButton());

      await waitFor(() => expect(exportMock).toHaveBeenCalled());
      for (const handler of Object.values(handlers)) expect(handler).not.toHaveBeenCalled();
    });

    it('says it is preparing while the export lasts, busy, and ignores a second press', async () => {
      let finish: () => void = () => undefined;
      exportMock.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
      await renderBar();

      await fireEvent.press(calendarButton());

      const busy = await screen.findByRole('button', { name: label.preparing() });
      expect(busy.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
      expect(within(busy).getByText(label.preparing())).toBeTruthy();
      expect(screen.queryByRole('button', { name: label.calendar() })).toBeNull();

      await fireEvent.press(busy);
      expect(exportMock).toHaveBeenCalledTimes(1);

      await act(async () => finish());
      expect(await screen.findByRole('button', { name: label.calendar() })).toBeTruthy();
      expect(screen.queryByText(label.preparing())).toBeNull();
    });

    it('shows no error and no retry after a successful export', async () => {
      await renderBar();

      await fireEvent.press(calendarButton());

      await waitFor(() => expect(exportMock).toHaveBeenCalled());
      expect(await screen.findByRole('button', { name: label.calendar() })).toBeTruthy();
      expect(screen.queryByText(i18n.t('errors.NETWORK_ERROR'))).toBeNull();
      expect(screen.queryByRole('button', { name: label.retry() })).toBeNull();
    });

    it.each([
      ['NETWORK_ERROR', networkError, true],
      ['EVENT_NOT_FOUND', notFound, false],
    ])(
      'tells %s in a live region below the bar, with a retry only if it can be retried',
      async (code, make, retryable) => {
        exportMock.mockRejectedValue(make());
        await renderBar();

        await fireEvent.press(calendarButton());

        expect(i18n.t(`errors.${code}`)).not.toBe(`errors.${code}`);
        const message = await screen.findByText(i18n.t(`errors.${code}`));
        expect(message.props.accessibilityLiveRegion).toBe('polite');
        // Not inside the bar: it goes below it, so the row of buttons stays a row of five.
        expect(within(bar()).queryByText(i18n.t(`errors.${code}`))).toBeNull();
        expect(!!screen.queryByRole('button', { name: label.retry() })).toBe(retryable);
        expect(within(bar()).getAllByRole('button')).toHaveLength(5);
        expect(calendarButton()).toBeTruthy();
      },
    );

    it('announces the error on iOS', async () => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
      exportMock.mockRejectedValue(notFound());
      await renderBar();

      await fireEvent.press(calendarButton());

      await screen.findByText(i18n.t('errors.EVENT_NOT_FOUND'));
      expect(announce).toHaveBeenCalledWith(i18n.t('errors.EVENT_NOT_FOUND'));
    });

    it('does not announce anything before there is an error', async () => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
      await renderBar();

      expect(announce).not.toHaveBeenCalled();
    });

    it('exports again when the retry is pressed, and the error goes away on success', async () => {
      exportMock.mockRejectedValueOnce(networkError());
      await renderBar();
      await fireEvent.press(calendarButton());
      await fireEvent.press(await screen.findByRole('button', { name: label.retry() }));

      await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(2));
      expect(exportMock.mock.calls[1][0]).toBe(EVENT_ID);
      await waitFor(() => expect(screen.queryByText(i18n.t('errors.NETWORK_ERROR'))).toBeNull());
      expect(screen.queryByRole('button', { name: label.retry() })).toBeNull();
    });
  });
});
