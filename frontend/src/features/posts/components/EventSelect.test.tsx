import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Platform, type StyleProp, StyleSheet, type ViewStyle } from 'react-native';

import '../../../shared/i18n';
import { moveFocusTo } from '../../../shared/a11y/moveFocusTo';
import { EventSelect } from './EventSelect';

jest.mock('../../../shared/a11y/moveFocusTo', () => ({ moveFocusTo: jest.fn() }));

// TG-943: the «Vincular a un evento» dropdown of the new post modal (ca is the test language).
const NONE_SELECTED = `${'Vincula a un esdeveniment (opcional)'}: Cap esdeveniment seleccionat`;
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

  it('TG-943 review: the closed button is named «label: choice», so the visible text is in the name (WCAG 2.5.3)', async () => {
    await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);
    expect(trigger().props.accessibilityLabel).toBe(
      'Vincula a un esdeveniment (opcional): Cap esdeveniment seleccionat',
    );
    await screen.rerender(<EventSelect value="ev-1" onChange={jest.fn()} events={EVENTS} />);
    expect(screen.getByRole('button', { name: `${GROUP}: Eclipsi lunar` })).toBeOnTheScreen();
  });

  it('shows the title of the chosen event on the closed button', async () => {
    await render(<EventSelect value="ev-2" onChange={jest.fn()} events={EVENTS} />);

    expect(screen.getByRole('button', { name: `${GROUP}: Pluja de Perseides` })).toBeOnTheScreen();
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
    await fireEvent.press(screen.getByRole('button', { name: `${GROUP}: Eclipsi lunar` }));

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
    await fireEvent.press(screen.getByRole('button', { name: `${GROUP}: Eclipsi lunar` }));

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

  describe('Escape on the web (TG-943 review)', () => {
    // A window and a document that dispatch like a browser: capture on the window first, then the
    // document in bubbling, unless a handler stops the propagation.
    type Handler = (event: unknown) => void;
    let win: { cap: Handler[]; bub: Handler[] };
    let doc: Handler[];

    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'web');
      win = { cap: [], bub: [] };
      doc = [];
      const w = globals.window as Record<string, unknown>;
      const isCapture = (o: unknown) =>
        o === true || (o as { capture?: boolean } | undefined)?.capture === true;
      w.addEventListener = jest.fn((type: string, handler: Handler, o?: unknown) => {
        if (type === 'keyup') (isCapture(o) ? win.cap : win.bub).push(handler);
      });
      w.removeEventListener = jest.fn((type: string, handler: Handler, o?: unknown) => {
        const list = isCapture(o) ? win.cap : win.bub;
        if (type === 'keyup')
          list.splice(list.indexOf(handler) >>> 0, list.includes(handler) ? 1 : 0);
      });
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: {
          addEventListener: (type: string, handler: Handler) =>
            type === 'keyup' && doc.push(handler),
          removeEventListener: (type: string, handler: Handler) => {
            if (type === 'keyup') doc = doc.filter((h) => h !== handler);
          },
        },
      });
    });

    afterEach(() => Reflect.deleteProperty(globalThis, 'document'));

    function keyup(name: string) {
      let stopped = false;
      const event = { key: name, stopPropagation: () => (stopped = true) };
      win.cap.forEach((h) => h(event));
      if (!stopped) doc.forEach((h) => h(event));
      return { reachedDocument: !stopped };
    }

    it('closes only the list on Escape (capture keyup), stops it reaching the modal and chooses nothing', async () => {
      const onChange = jest.fn();
      await render(<EventSelect value={undefined} onChange={onChange} events={EVENTS} />);
      await fireEvent.press(trigger());
      expect(win.cap).toHaveLength(1);

      let result = { reachedDocument: true };
      await act(async () => {
        result = keyup('Escape');
      });

      expect(result.reachedDocument).toBe(false);
      expect(screen.queryByLabelText(GROUP)).toBeNull();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('does not use keydown, nor the bubbling phase', async () => {
      await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);
      await fireEvent.press(trigger());

      const w = globals.window as { addEventListener: jest.Mock };
      expect(w.addEventListener).not.toHaveBeenCalledWith(
        'keydown',
        expect.anything(),
        expect.anything(),
      );
      expect(w.addEventListener).toHaveBeenCalledWith('keyup', expect.any(Function), true);
      expect(win.bub).toHaveLength(0);
    });

    it('ignores other keys: the list stays open and the key goes on to the document', async () => {
      await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);
      await fireEvent.press(trigger());

      let result = { reachedDocument: false };
      await act(async () => {
        result = keyup('Enter');
      });

      expect(result.reachedDocument).toBe(true);
      expect(group().props.accessibilityRole).toBe('radiogroup');
    });

    it('listens only while the list is open and removes the same capture listener on closing', async () => {
      await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);
      expect(win.cap).toHaveLength(0);

      await fireEvent.press(trigger());
      const handler = win.cap[0];
      expect(win.cap).toHaveLength(1);

      await fireEvent.press(trigger());
      expect(win.cap).toHaveLength(0);
      const w = globals.window as { removeEventListener: jest.Mock };
      expect(w.removeEventListener).toHaveBeenCalledWith('keyup', handler, true);
    });

    it('with the list closed Escape is not stopped: it reaches the document', async () => {
      await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);

      expect(keyup('Escape').reachedDocument).toBe(true);
    });

    it('does not listen on native platforms', async () => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);
      await fireEvent.press(trigger());

      expect(win.cap).toHaveLength(0);
      expect(win.bub).toHaveLength(0);
    });
  });

  describe('focus back to the button (TG-943 review)', () => {
    beforeEach(() => jest.mocked(moveFocusTo).mockClear());

    it('does not move the focus on the first render nor when opening', async () => {
      await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);
      expect(moveFocusTo).not.toHaveBeenCalled();

      await fireEvent.press(trigger());
      expect(moveFocusTo).not.toHaveBeenCalled();
    });

    it('moves the focus to the button when an option is chosen', async () => {
      await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);
      await fireEvent.press(trigger());

      await fireEvent.press(screen.getByRole('radio', { name: 'Eclipsi lunar' }));

      expect(moveFocusTo).toHaveBeenCalledTimes(1);
      expect(moveFocusTo).toHaveBeenCalledWith(expect.objectContaining({}));
    });

    it('moves the focus to the button when it is pressed again to close', async () => {
      await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);
      await fireEvent.press(trigger());

      await fireEvent.press(trigger());

      expect(moveFocusTo).toHaveBeenCalledTimes(1);
    });

    it('does not move the focus on the web, where the focus trap does it', async () => {
      jest.replaceProperty(Platform, 'OS', 'web');
      const w = globals.window as Record<string, unknown>;
      w.addEventListener = jest.fn();
      w.removeEventListener = jest.fn();
      await render(<EventSelect value={undefined} onChange={jest.fn()} events={EVENTS} />);
      await fireEvent.press(trigger());

      await fireEvent.press(trigger());

      expect(moveFocusTo).not.toHaveBeenCalled();
    });
  });
});
