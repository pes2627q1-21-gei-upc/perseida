import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { createRef, type ComponentRef } from 'react';
import * as ReactNative from 'react-native';
import { Linking, StyleSheet, type Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  launchEvent,
  lunarEvent,
  meteorShowerEvent,
  solarEvent,
} from '../../../../__mocks__/events';
import i18n from '../../../shared/i18n';
import { radii, spacing, typography } from '../../../shared/theme';
import { colors } from '../../../shared/theme/colors';
import { classifyEvents } from '../classifyEvents';
import { formatEventDateTime, formatEventWhere } from '../formatEvent';
import { EventSummaryContent } from './EventSummaryContent';

// TG-964 (US TG-950): the body of the summary of an event, shared by the page of the summary
// (EventSummaryScreen). It is what the sheet used to show (TG-52, TG-957, TG-960), without the
// Modal, the glass panel nor the close button: the arrow of the top bar of the page closes it.

// SecureStore is native: an empty in-memory store, so the content has no session.
jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async () => undefined),
  getItemAsync: jest.fn(async () => null),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
// The carousel of photos has its own tests: here it only shows the event it is mounted with
// (TG-957, TG-960).
jest.mock('../../posts/components/EventPhotoCarousel', () => ({
  EventPhotoCarousel: (props: { eventId: string }) => {
    const { Text: MockText } = jest.requireActual<typeof import('react-native')>('react-native');
    return <MockText testID="event-photo-carousel">{props.eventId}</MockText>;
  },
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const { active, upcoming } = classifyEvents([meteorShowerEvent], [launchEvent, solarEvent]);
const [leonids] = active;
const [launch, eclipse] = upcoming;

type ContentProps = Parameters<typeof EventSummaryContent>[0];

async function renderContent(event: ContentProps['event'], props: Partial<ContentProps> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <EventSummaryContent {...props} event={event} />
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  // Linking.openURL is already a mock in jest-expo: clear its calls between tests.
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('EventSummaryContent (TG-964)', () => {
  it('shows the title and the start and end dates (TG-52, criterion 3)', async () => {
    await renderContent(launch);

    expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();
    expect(screen.getByText('Inici')).toBeTruthy();
    expect(
      screen.getByText(formatEventDateTime(launchEvent.starts_at, i18n.language)),
    ).toBeTruthy();
    expect(screen.getByText('Fi')).toBeTruthy();
    expect(screen.getByText(formatEventDateTime(launchEvent.ends_at, i18n.language))).toBeTruthy();
  });

  it('does not show the category nor the «Active» label under the title (TG-957)', async () => {
    await renderContent(leonids);

    expect(screen.queryByText(i18n.t(`events.category.${leonids.category}`))).toBeNull();
    expect(screen.queryByText(i18n.t('events.status.active'))).toBeNull();
  });

  it('does not have the 24-hour stories nor the feed of posts (TG-957)', async () => {
    await renderContent(launch);

    expect(screen.queryByRole('header', { name: 'Fotos de les últimes 24 h' })).toBeNull();
    expect(screen.queryByRole('header', { name: 'Publicacions' })).toBeNull();
    expect(screen.queryByLabelText('La teva publicació')).toBeNull();
  });

  it('mounts the carousel of photos with the id of the event (TG-957)', async () => {
    await renderContent(launch);

    expect(screen.getByTestId('event-photo-carousel')).toHaveTextContent(launch.id);
  });

  it('adds the summary and where the event can be seen', async () => {
    await renderContent(launch);

    expect(screen.getByText(launchEvent.summary)).toBeTruthy();
    expect(screen.getByText('28,56° N · 80,58° O')).toBeTruthy();
  });

  it('says where an event that is happening now can be seen, without the «Active now» label (TG-957)', async () => {
    await renderContent(leonids);

    expect(screen.queryByText('Actiu ara')).toBeNull();
    expect(screen.getByText('Visible des de qualsevol lloc')).toBeTruthy();
  });

  it('opens the source in the browser', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderContent(eclipse);

    await fireEvent.press(screen.getByRole('link', { name: 'Més informació' }));

    expect(openURL).toHaveBeenCalledWith(solarEvent.source_url);
  });

  it('has no source link when the event has no source', async () => {
    await renderContent(classifyEvents([], [lunarEvent]).all[0]);

    expect(screen.queryByRole('link', { name: 'Més informació' })).toBeNull();
  });

  it('never opens a source that is not plain https', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderContent({ ...launch, source_url: 'javascript:alert(1)' });

    expect(screen.queryByRole('link', { name: 'Més informació' })).toBeNull();
    expect(openURL).not.toHaveBeenCalled();
  });
});

describe('EventSummaryContent is the body of a page, not a sheet (TG-964)', () => {
  it('has no close button: the arrow of the top bar closes the page', async () => {
    await renderContent(launch);

    for (const language of ['ca', 'es', 'en']) {
      const label = i18n.t('events.sheet.close', { lng: language });
      expect(screen.queryByRole('button', { name: label })).toBeNull();
    }
    expect(
      screen.queryByTestId('event-sheet-backdrop', { includeHiddenElements: true }),
    ).toBeNull();
  });

  it('has no Modal, no glass panel and no side panel of its own: the page has the sky behind', async () => {
    await renderContent(launch);

    expect(screen.queryByTestId('event-sheet')).toBeNull();
    expect(screen.queryByTestId('event-sheet-side')).toBeNull();
    expect(screen.queryAllByTestId('glass-panel')).toHaveLength(0);
  });

  it('fills the height of the page and scrolls inside it, without a fixed maxHeight', async () => {
    await renderContent(launch);

    const [scroll] = screen.root!.queryAll((node) => node.type === 'RCTScrollView');
    const style = StyleSheet.flatten(scroll.props.style);
    expect(style.flex).toBe(1);
    expect(style.maxHeight).toBeUndefined();
  });

  it('gives the title to the ref of the page, so the focus can go there on the web', async () => {
    const titleRef = createRef<ComponentRef<typeof Text>>();
    await renderContent(launch, { titleRef });

    // The ref is the Text of the title (under Jest, an instance that keeps its props).
    const title = titleRef.current as unknown as { props: Record<string, unknown> } | null;
    expect(title?.props).toMatchObject({
      accessibilityRole: 'header',
      children: launchEvent.title,
    });
  });

  it('keeps the heading layout and the title styled (TG-866)', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    await renderContent(leonids);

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

  it('keeps the title and the star of the header out of the scroll (TG-866)', async () => {
    await renderContent(launch);

    const [scroll] = screen.root!.queryAll((node) => node.type === 'RCTScrollView');
    expect(screen.getByRole('header', { name: launchEvent.title })).toBeTruthy();
    expect(within(scroll).queryByRole('header', { name: launchEvent.title })).toBeNull();
    expect(
      screen.getByRole('button', {
        name: i18n.t('events.subscription.follow', { title: launchEvent.title }),
      }),
    ).toBeTruthy();
  });
});

// TG-957 (US TG-950): the order of the summary, now on the page.
describe('EventSummaryContent layout (TG-957, TG-964)', () => {
  const where = () => formatEventWhere(eclipse.location, i18n.t.bind(i18n), i18n.language);

  it('puts the blocks in the order of the design', async () => {
    await renderContent(eclipse, { onShowOutings: jest.fn() });

    const tree = JSON.stringify(screen.toJSON());
    const at = (text: string) => tree.indexOf(JSON.stringify(text));
    const order = [
      at(eclipse.title),
      at('Inici'),
      at(where()),
      at(eclipse.summary),
      at('Més informació'),
      tree.indexOf('"event-photo-carousel"'),
      tree.indexOf('"event-action-bar"'),
    ];
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
  });

  it('groups the start, the end and where it can be seen in a single block', async () => {
    await renderContent(eclipse);

    const block = screen.getByText(where()).parent!;
    expect(within(block).getByText('Inici')).toBeTruthy();
    expect(within(block).getByText('Fi')).toBeTruthy();
  });

  it('shows the actions on a solid rounded bar, like the actions of an outing', async () => {
    await renderContent(launch, { onShowOutings: jest.fn() });

    const bar = StyleSheet.flatten(screen.getByTestId('event-action-bar').props.style);
    expect(bar).toMatchObject({
      borderRadius: radii.lg,
      backgroundColor: colors.dia.surface.glassSolid,
    });
  });

  it('leaves more room between the end time and the place than between the dates', async () => {
    await renderContent(launch, { onShowOutings: jest.fn() });

    const place = screen.getByText(
      formatEventWhere(launch.location, i18n.t.bind(i18n), i18n.language),
    );
    expect(StyleSheet.flatten(place.props.style)).toMatchObject({ marginTop: spacing.sm });
  });

  it('keeps the actions close to the photos, with less room than between the other blocks', async () => {
    await renderContent(launch, { onShowOutings: jest.fn() });

    const slot = StyleSheet.flatten(screen.getByTestId('event-action-bar-slot').props.style);
    expect(slot).toMatchObject({ marginTop: spacing.xs });
    expect(screen.getByTestId('event-action-bar-slot')).toContainElement(
      screen.getByTestId('event-action-bar'),
    );
  });

  it('keeps the action bar out of the scroll, fixed at the bottom', async () => {
    await renderContent(launch, { onShowOutings: jest.fn() });

    const [scroll] = screen.root!.queryAll((node) => node.type === 'RCTScrollView');
    expect(screen.getByTestId('event-action-bar')).toBeTruthy();
    expect(within(scroll).queryByTestId('event-action-bar')).toBeNull();
    // The carousel of photos does scroll with the content.
    expect(within(scroll).getByTestId('event-photo-carousel')).toBeTruthy();
  });

  it('does not have the old buttons nor the calendar button inside the content', async () => {
    await renderContent(launch, {
      onShowOutings: jest.fn(),
      onShowZones: jest.fn(),
      onShowDetails: jest.fn(),
    });

    for (const name of [
      "Sortides d'aquest esdeveniment",
      'Salidas de este evento',
      'Outings for this event',
      'Punts de trobada',
      'Puntos de encuentro',
      'Meeting points',
      'Zones per observar',
      'Zonas para observar',
      'Places to observe',
      'Fitxa tècnica',
      'Ficha técnica',
      'Technical sheet',
      'Afegeix al calendari',
      'Añadir al calendario',
      'Add to calendar',
    ]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });
});

// The actions of the page are the bar of TG-955; here only that it is wired (TG-957, TG-964).
describe('EventSummaryContent action bar (TG-957, TG-964)', () => {
  const label = {
    chat: () => i18n.t('events.sheet.actionChat'),
    zones: () => i18n.t('events.sheet.actionZones'),
    outings: () => i18n.t('events.sheet.actionOutings'),
    details: () => i18n.t('events.sheet.actionDetails'),
  };

  it('gives the id of the event to the four actions', async () => {
    const handlers = {
      onShowChat: jest.fn(),
      onShowZones: jest.fn(),
      onShowOutings: jest.fn(),
      onShowDetails: jest.fn(),
    };
    await renderContent(eclipse, handlers);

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

  it('only has the actions whose callback the page gives', async () => {
    await renderContent(launch, { onShowChat: jest.fn() });

    expect(screen.getByRole('button', { name: label.chat() })).toBeTruthy();
    for (const key of ['zones', 'outings', 'details'] as const) {
      expect(screen.queryByRole('button', { name: label[key]() })).toBeNull();
    }
  });

  it('has the calendar action even without any callback', async () => {
    await renderContent(launch);

    expect(
      screen.getByRole('button', { name: i18n.t('events.sheet.actionCalendar') }),
    ).toBeTruthy();
  });
});
