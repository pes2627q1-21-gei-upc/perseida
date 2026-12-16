import { render } from '@testing-library/react-native';
import { Platform } from 'react-native';

import '../../../../shared/i18n';
import { SuspendDialog } from './SuspendDialog';

// TG-361: the focus trap and Escape handling of the dialog on the web.

interface FakeControl {
  tabIndex: number;
  focus: jest.Mock;
}

const SELECTOR =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [role="button"]:not([aria-disabled="true"]), [tabindex]:not([tabindex="-1"])';

let listeners: { type: string; handler: (event: unknown) => void; capture: unknown }[];
let dialog: { querySelectorAll: jest.Mock } | null;
let controls: FakeControl[];
let selectors: string[];
const globals = globalThis as unknown as Record<string, unknown>;
let restoreOS: (() => void) | undefined;
const setOS = (os: 'web' | 'ios') => {
  restoreOS?.();
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true, writable: true });
  restoreOS = () =>
    Object.defineProperty(Platform, 'OS', { value: original, configurable: true, writable: true });
};
const originalDocument = globals.document;
const originalAdd = (globals.window as { addEventListener?: unknown })?.addEventListener;
const originalRemove = (globals.window as { removeEventListener?: unknown })?.removeEventListener;

const control = (tabIndex = 0): FakeControl => ({ tabIndex, focus: jest.fn() });

function key(name: string, shiftKey = false) {
  const event = { key: name, shiftKey, preventDefault: jest.fn() };
  listeners.filter((l) => l.type === 'keydown').forEach((l) => l.handler(event));
  return event;
}

beforeEach(() => {
  listeners = [];
  controls = [control(), control(), control()];
  selectors = [];
  dialog = { querySelectorAll: jest.fn(() => controls) };
  const win = globals.window as Record<string, unknown>;
  win.addEventListener = jest.fn(
    (type: string, handler: (e: unknown) => void, capture: unknown) => {
      listeners.push({ type, handler, capture });
    },
  );
  win.removeEventListener = jest.fn((type: string, handler: unknown, capture: unknown) => {
    listeners = listeners.filter(
      (l) => !(l.type === type && l.handler === handler && l.capture === capture),
    );
  });
  globals.document = {
    activeElement: null,
    querySelector: jest.fn((selector: string) => {
      selectors.push(selector);
      return dialog;
    }),
  };
  setOS('web');
});

afterEach(() => {
  restoreOS?.();
  restoreOS = undefined;
  globals.document = originalDocument;
  const win = globals.window as Record<string, unknown>;
  win.addEventListener = originalAdd;
  win.removeEventListener = originalRemove;
});

const setActive = (element: FakeControl | null) => {
  (globals.document as { activeElement: unknown }).activeElement = element;
};

const mount = async (onCancel = jest.fn()) => ({
  onCancel,
  view: await render(<SuspendDialog name="Pol" onConfirm={jest.fn()} onCancel={onCancel} />),
});

describe('SuspendDialog focus trap on the web', () => {
  it('registers one capturing keydown listener and removes it on unmount', async () => {
    const { view } = await mount();
    expect(listeners).toHaveLength(1);
    expect(listeners[0].type).toBe('keydown');
    expect(listeners[0].capture).toBe(true);
    const win = globals.window as { removeEventListener: jest.Mock };
    await view.unmount();
    expect(win.removeEventListener).toHaveBeenCalledWith('keydown', expect.any(Function), true);
    expect(listeners).toHaveLength(0);
  });

  it('registers nothing outside the web', async () => {
    setOS('ios');
    await mount();
    expect(listeners).toHaveLength(0);
  });

  it('cancels on Escape and prevents the default', async () => {
    const { onCancel } = await mount();
    const event = key('Escape');
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(selectors).toHaveLength(0);
  });

  it('ignores the keys that are not Escape or Tab', async () => {
    const { onCancel } = await mount();
    const event = key('Enter');
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(selectors).toHaveLength(0);
  });

  it('looks for the dialog by its test id and for the enabled controls', async () => {
    await mount();
    setActive(controls[1]);
    key('Tab');
    expect(selectors).toEqual(['[data-testid="suspend-dialog"]']);
    expect(dialog?.querySelectorAll).toHaveBeenCalledWith(SELECTOR);
  });

  it('wraps from the last control to the first with Tab', async () => {
    await mount();
    setActive(controls[2]);
    const event = key('Tab');
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(controls[0].focus).toHaveBeenCalledTimes(1);
    expect(controls[2].focus).not.toHaveBeenCalled();
  });

  it('wraps from the first control to the last with Shift+Tab', async () => {
    await mount();
    setActive(controls[0]);
    const event = key('Tab', true);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(controls[2].focus).toHaveBeenCalledTimes(1);
    expect(controls[0].focus).not.toHaveBeenCalled();
  });

  it('brings focus to the first control with Tab when it is outside the dialog', async () => {
    await mount();
    setActive(null);
    const event = key('Tab');
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(controls[0].focus).toHaveBeenCalledTimes(1);
  });

  it('brings focus to the last control with Shift+Tab when it is outside the dialog', async () => {
    await mount();
    setActive(null);
    const event = key('Tab', true);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(controls[2].focus).toHaveBeenCalledTimes(1);
    expect(controls[0].focus).not.toHaveBeenCalled();
  });

  it('does not wrap in the middle of the dialog', async () => {
    await mount();
    setActive(controls[1]);
    let event = key('Tab');
    expect(event.preventDefault).not.toHaveBeenCalled();
    event = key('Tab', true);
    expect(event.preventDefault).not.toHaveBeenCalled();
    controls.forEach((c) => expect(c.focus).not.toHaveBeenCalled());
  });

  it('does not wrap Shift+Tab on the last control nor Tab on the first', async () => {
    await mount();
    setActive(controls[2]);
    expect(key('Tab', true).preventDefault).not.toHaveBeenCalled();
    setActive(controls[0]);
    expect(key('Tab').preventDefault).not.toHaveBeenCalled();
  });

  it('skips the controls that are not reachable with the keyboard', async () => {
    controls = [control(-1), control(0), control(0), control(-1)];
    await mount();
    setActive(controls[2]);
    key('Tab');
    expect(controls[1].focus).toHaveBeenCalledTimes(1);
    expect(controls[0].focus).not.toHaveBeenCalled();
  });

  it('does nothing when the dialog is not in the document', async () => {
    dialog = null;
    await mount();
    const event = key('Tab');
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('does nothing when the dialog has no controls', async () => {
    controls = [];
    await mount();
    const event = key('Tab');
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('re-registers when the cancel handler changes', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const view = await render(<SuspendDialog name="Pol" onConfirm={jest.fn()} onCancel={first} />);
    await view.rerender(<SuspendDialog name="Pol" onConfirm={jest.fn()} onCancel={second} />);
    expect(listeners).toHaveLength(1);
    key('Escape');
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });
});
