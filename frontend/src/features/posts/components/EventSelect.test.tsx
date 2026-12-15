import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Platform, type StyleProp, StyleSheet, type ViewStyle } from 'react-native';

import '../../../shared/i18n';
import { EventSelect } from './EventSelect';

// TG-943: the «Vincular a un evento» dropdown of the new post modal (ca is the test language).
const NONE_SELECTED = 'Cap esdeveniment seleccionat';
const NO_EVENT = 'Cap esdeveniment';
const GROUP = 'Vincula a un esdeveniment (opcional)';

// The group is named like the field label, as in EventField, so it is read with its name.
function group() {
  return screen.getByLabelText(GROUP);
}
const EVENTS = [
  { id: 'ev-1', title: 'Eclipsi lunar' },
  { id: 'ev-2', title: 'Pluja de Perseides' },
];

const globals = globalThis as unknown as Record<string, unknown>;
let listeners: { type: string; handler: (event: unknown) => void }[];
const originalAdd = (globals.window as { addEventListener?: unknown })?.addEventListener;
const originalRemove = (globals.window as { removeEventListener?: unknown })?.removeEventListener;

type Tree = ReturnType<typeof screen.toJSON>;
function findHost(node: Tree, type: string): { props?: Record<string, unknown> } | null {
  if (!node || typeof node === 'string') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = findHost(child, type);
      if (match) return match;
    }
    return null;
  }
  if (node.type === type) return node as { props?: Record<string, unknown> };
  for (const child of node.children ?? []) {
    const match = findHost(child as Tree, type);
    if (match) return match;
  }
  return null;
}

function trigger(name = NONE_SELECTED) {
  return screen.getByRole('button', { name });
}

beforeEach(() => {
  listeners = [];
});

afterEach(() => {
  jest.restoreAllMocks();
  const win = globals.window as Record<string, unknown> | undefined;
  if (win) {
    win.addEventListener = originalAdd;
    win.removeEventListener = originalRemove;
  }
});

describe('EventSelect (TG-943)', () => {
  it('is a closed button that says no event is selected, with no options shown', async () => {
    await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);

    expect(trigger()).toBeOnTheScreen();
    expect(trigger().props.accessibilityState?.expanded).toBe(false);
    expect(screen.queryByLabelText(GROUP)).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByText('Eclipsi lunar')).toBeNull();
  });

  it('shows the title of the chosen event on the closed button', async () => {
    await render(<EventSelect value="ev-2" onChange={jest.fn()} events={EVENTS} />);

    expect(screen.getByRole('button', { name: 'Pluja de Perseides' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: NONE_SELECTED })).toBeNull();
  });

  it('opens a radio group below with «no event» and every event, and marks the expanded state', async () => {
    await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);

    await fireEvent.press(trigger());

    expect(trigger().props.accessibilityState?.expanded).toBe(true);
    expect(group().props.accessibilityRole).toBe('radiogroup');
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByRole('radio', { name: NO_EVENT })).toBeOnTheScreen();
    for (const event of EVENTS) {
      expect(screen.getByRole('radio', { name: event.title })).toBeOnTheScreen();
    }
  });

  it('marks only the current choice as checked', async () => {
    await render(<EventSelect value="ev-1" onChange={jest.fn()} events={EVENTS} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Eclipsi lunar' }));

    expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(1);
    expect(screen.getByRole('radio', { name: 'Eclipsi lunar', checked: true })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: NO_EVENT, checked: false })).toBeOnTheScreen();
  });

  it('marks «no event» as checked when nothing is chosen', async () => {
    await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);
    await fireEvent.press(trigger());

    expect(screen.getByRole('radio', { name: NO_EVENT, checked: true })).toBeOnTheScreen();
    expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(1);
  });

  it('calls onChange with the id of the event picked and closes the list', async () => {
    const onChange = jest.fn();
    await render(<EventSelect value={undefined} onChange={onChange} events={EVENTS} />);
    await fireEvent.press(trigger());

    await fireEvent.press(screen.getByRole('radio', { name: 'Pluja de Perseides' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('ev-2');
    expect(screen.queryByLabelText(GROUP)).toBeNull();
    expect(trigger().props.accessibilityState?.expanded).toBe(false);
  });

  it('calls onChange with undefined when «no event» is picked, and closes the list', async () => {
    const onChange = jest.fn();
    await render(<EventSelect value="ev-1" onChange={onChange} events={EVENTS} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Eclipsi lunar' }));

    await fireEvent.press(screen.getByRole('radio', { name: NO_EVENT }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(undefined);
    expect(screen.queryByLabelText(GROUP)).toBeNull();
  });

  it('closes the list when the button is pressed again, without changing anything', async () => {
    const onChange = jest.fn();
    await render(<EventSelect value={undefined} onChange={onChange} events={EVENTS} />);
    await fireEvent.press(trigger());

    await fireEvent.press(trigger());

    expect(screen.queryByLabelText(GROUP)).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('offers only «no event» when there are no events', async () => {
    await render(<EventSelect value={undefined} onChange={jest.fn()} events={[]} />);
    await fireEvent.press(trigger());

    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('radio', { name: NO_EVENT })).toBeOnTheScreen();
  });

  it('keeps a long list inside a scrollable area with a maximum height', async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      id: `e${i}`,
      title: `Esdeveniment ${i}`,
    }));
    await render(<EventSelect value={undefined} onChange={jest.fn()} events={many} />);
    await fireEvent.press(trigger());

    expect(screen.getAllByRole('radio')).toHaveLength(21);
    const scroll = findHost(screen.toJSON(), 'RCTScrollView');
    expect(scroll).not.toBeNull();
    const style = StyleSheet.flatten(scroll?.props?.style as StyleProp<ViewStyle>) as {
      maxHeight?: unknown;
    };
    expect(typeof style.maxHeight).toBe('number');
    expect(style.maxHeight as number).toBeGreaterThan(0);
  });

  describe('on the web', () => {
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'web');
      const win = globals.window as Record<string, unknown>;
      win.addEventListener = jest.fn((type: string, handler: (e: unknown) => void) => {
        listeners.push({ type, handler });
      });
      win.removeEventListener = jest.fn((type: string, handler: unknown) => {
        listeners = listeners.filter((l) => !(l.type === type && l.handler === handler));
      });
    });

    const key = (name: string) => {
      const event = { key: name, preventDefault: jest.fn() };
      listeners.filter((l) => l.type === 'keydown').forEach((l) => l.handler(event));
      return event;
    };

    it('closes the open list on Escape and does not choose anything', async () => {
      const onChange = jest.fn();
      await render(<EventSelect value={undefined} onChange={onChange} events={EVENTS} />);
      await fireEvent.press(trigger());
      expect(group().props.accessibilityRole).toBe('radiogroup');

      await act(async () => {
        key('Escape');
      });

      expect(screen.queryByLabelText(GROUP)).toBeNull();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('ignores other keys', async () => {
      await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);
      await fireEvent.press(trigger());

      await act(async () => {
        key('Enter');
      });

      expect(group().props.accessibilityRole).toBe('radiogroup');
    });

    it('listens for keys only while the list is open', async () => {
      await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);
      expect(listeners.filter((l) => l.type === 'keydown')).toHaveLength(0);

      await fireEvent.press(trigger());
      expect(listeners.filter((l) => l.type === 'keydown').length).toBeGreaterThan(0);

      await fireEvent.press(trigger());
      expect(listeners.filter((l) => l.type === 'keydown')).toHaveLength(0);
    });
  });
});
