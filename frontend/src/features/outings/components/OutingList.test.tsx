import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, Platform, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { launchEvent, lunarEvent, meteorShowerEvent } from '../../../../__mocks__/events';
import { classifyEvents } from '../../events/classifyEvents';
import { myOuting, otherOuting } from '../../../../__mocks__/outings';
import { formatDateTime } from '../formatOuting';
import { OutingList } from './OutingList';

// The title of the event comes from the events of the map, which have their own tests.
const mockEvents = classifyEvents([meteorShowerEvent], [launchEvent, lunarEvent]);
jest.mock('../../events/hooks/useEvents', () => ({
  useMapEvents: () => ({ data: mockEvents }),
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
type TestNode = ReturnType<typeof screen.getByLabelText>;
const LABEL = 'Llista de sortides';

async function renderList(onSelect = jest.fn()) {
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <OutingList outings={[myOuting, otherOuting]} label={LABEL} onSelect={onSelect} />
    </SafeAreaProvider>,
  );
  return onSelect;
}

describe('OutingList', () => {
  it('is a list with an accessible name', async () => {
    await renderList();

    // A list is a container, not an accessibility element, so it is found by its label.
    expect(screen.getByLabelText(LABEL).props.accessibilityRole).toBe('list');
  });

  it('shows one row per outing with its title, when it starts and who organises it', async () => {
    await renderList();

    const when = formatDateTime(myOuting.starts_at, 'ca');
    expect(screen.getByText(myOuting.title)).toBeOnTheScreen();
    expect(screen.getAllByText(when)).toHaveLength(2);
    expect(screen.getByText('Organitza:', { exact: false })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: 'Raquel' })).toBeOnTheScreen();
  });

  it('says a Perseida user organises it when the author has no name', async () => {
    await renderList();

    expect(screen.getByRole('link', { name: 'Una usuària de Perseida' })).toBeOnTheScreen();
  });

  it('reads each row as one button that says all of it', async () => {
    await renderList();

    const when = formatDateTime(myOuting.starts_at, 'ca');
    expect(
      screen.getByRole('button', {
        name: `${myOuting.title}, ${when}, Organitza: Raquel, Esdeveniment: ${meteorShowerEvent.title}`,
      }),
    ).toBeOnTheScreen();
  });

  it('opens the outing the person taps', async () => {
    const onSelect = await renderList();

    await fireEvent.press(screen.getByText(otherOuting.title));

    expect(onSelect).toHaveBeenCalledWith(otherOuting.id);
  });

  it('says which event the outing is linked to, with its title', async () => {
    await renderList();

    expect(screen.getByText(`Esdeveniment: ${meteorShowerEvent.title}`)).toBeOnTheScreen();
  });

  it('says nothing about an event when the outing has none', async () => {
    await renderList();

    // Only the outing with an event has the line: the other one has none.
    expect(screen.getAllByText(/^Esdeveniment: /)).toHaveLength(1);
  });

  it('says the outing is linked to an event when its title is not known', async () => {
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <OutingList
          outings={[{ ...myOuting, event_id: 'gone-event' }]}
          label={LABEL}
          onSelect={jest.fn()}
        />
      </SafeAreaProvider>,
    );

    expect(screen.getByText('Sortida lligada a un esdeveniment')).toBeOnTheScreen();
    expect(screen.queryByText(/^Esdeveniment: /)).toBeNull();
  });
});

describe('OutingList footer (TG-644)', () => {
  function renderWith(props: Partial<React.ComponentProps<typeof OutingList>>) {
    return (
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <OutingList
          outings={[myOuting, otherOuting]}
          label={LABEL}
          onSelect={jest.fn()}
          {...props}
        />
      </SafeAreaProvider>
    );
  }

  /** The ancestors of the indicator, from it up to the first one that is a live region. */
  function footerChain(): TestNode[] {
    const chain: TestNode[] = [];
    let node: TestNode | null = within(screen.getByLabelText(LABEL)).getByLabelText(
      'Carregant sortides',
    );
    while (node) {
      chain.push(node);
      if (node.props.accessibilityLiveRegion) break;
      node = node.parent;
    }
    return chain;
  }

  afterEach(() => jest.restoreAllMocks());

  it('wraps the loading indicator in a polite live region', async () => {
    await render(renderWith({ loadingMore: true }));

    const container = footerChain().at(-1);
    expect(container?.props.accessibilityLiveRegion).toBe('polite');
  });

  it('keeps its own vertical room, not only the bottom inset (0 on Android and the web)', async () => {
    await render(renderWith({ loadingMore: true }));

    const room = footerChain().some((node) => {
      const style = StyleSheet.flatten(node.props.style) ?? {};
      return (
        (style.minHeight ?? 0) > 0 ||
        (style.height ?? 0) > 0 ||
        (style.paddingVertical ?? 0) > 0 ||
        (style.paddingTop ?? 0) + (style.paddingBottom ?? 0) > 0
      );
    });
    expect(room).toBe(true);
  });

  it('on iOS announces that it is loading when the next page starts to come', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
    const { rerender } = await render(renderWith({ loadingMore: false }));
    expect(announce).not.toHaveBeenCalled();

    await rerender(renderWith({ loadingMore: true }));

    expect(announce).toHaveBeenCalledWith('Carregant sortides');
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it('on Android the live region is enough: nothing is announced by hand', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
    const { rerender } = await render(renderWith({ loadingMore: false }));

    await rerender(renderWith({ loadingMore: true }));

    expect(announce).not.toHaveBeenCalled();
  });

  describe('when the next page failed', () => {
    it('shows an alert with the error at the foot of the list, and keeps the rows', async () => {
      await render(renderWith({ loadMoreError: 'SESSION_UNAVAILABLE', onRetryMore: jest.fn() }));

      expect(within(screen.getByLabelText(LABEL)).getByRole('alert')).toBeOnTheScreen();
      expect(screen.getByText(myOuting.title)).toBeOnTheScreen();
    });

    it('offers to try again, which asks only for the next page', async () => {
      const onRetryMore = jest.fn();
      await render(renderWith({ loadMoreError: 'SESSION_UNAVAILABLE', onRetryMore }));

      await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

      expect(onRetryMore).toHaveBeenCalledTimes(1);
    });

    it('offers no retry when it is not given a way to try again', async () => {
      await render(renderWith({ loadMoreError: 'INVALID_SESSION' }));

      expect(screen.getByRole('alert')).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
    });

    it('shows no error row when nothing failed', async () => {
      await render(renderWith({}));

      expect(screen.queryByRole('alert')).toBeNull();
    });
  });
});
