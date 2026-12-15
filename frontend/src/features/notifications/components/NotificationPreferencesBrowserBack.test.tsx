import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import i18n from '../../../shared/i18n';
import type { NotificationPreferences } from '../api/notificationPreferences';
import { useNotificationPreferences } from '../hooks/useNotificationPreferences';
import { useSaveNotificationPreferences } from '../hooks/useSaveNotificationPreferences';
import { NotificationPreferencesScreen } from './NotificationPreferencesScreen';

// TG-881: the back button of the browser also asks before losing changes (review of PR #311).
jest.mock('../hooks/useNotificationPreferences');
jest.mock('../hooks/useSaveNotificationPreferences');
const mockRouter = { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn() };
// The screen keeps the focus unless a test takes it away (another tab) and gives it back.
const mockFocus = { focused: true, listeners: new Set<() => void>() };
jest.mock('expo-router', () => {
  const { useEffect, useState } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => mockRouter,
    useFocusEffect: (effect: () => void | (() => void)) => {
      const [focused, setFocused] = useState(mockFocus.focused);
      useEffect(() => {
        const sync = () => setFocused(mockFocus.focused);
        mockFocus.listeners.add(sync);
        return () => {
          mockFocus.listeners.delete(sync);
        };
      }, []);
      useEffect(() => (focused ? effect() : undefined), [effect, focused]);
    },
  };
});
const setFocus = (focused: boolean) =>
  act(async () => {
    mockFocus.focused = focused;
    mockFocus.listeners.forEach((sync) => sync());
  });

type Listener = (event: { preventDefault: () => void }) => void;

/**
 * The part of `window` the screen can use to hold the back button. The person arrives with one
 * page behind: `depth` counts the steps added on top of the screen (-1 means it was left).
 */
function fakeBrowser() {
  const listeners = new Map<string, Set<Listener>>();
  let index = 1;
  const emit = (type: string, event = { preventDefault: () => {} }) =>
    [...(listeners.get(type) ?? [])].forEach((listener) => listener(event));
  const globals = {
    history: {
      state: { id: 'preferences' },
      pushState: () => {
        index += 1;
      },
      // As in a browser, popstate arrives later.
      back: () => {
        index -= 1;
        void Promise.resolve().then(() => emit('popstate'));
      },
    },
    addEventListener: (type: string, listener: Listener) => {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
    },
    removeEventListener: (type: string, listener: Listener) => {
      listeners.get(type)?.delete(listener);
    },
  };
  const target = window as unknown as Record<string, unknown>;
  const originals = Object.keys(globals).map(
    (key) => [key, Object.getOwnPropertyDescriptor(target, key)] as const,
  );
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(target, key, { value, configurable: true, writable: true });
  }
  return {
    depth: () => index - 1,
    pressBack: () => act(async () => globals.history.back()),
    /** Whether closing or reloading the tab would make the browser ask. */
    asksOnClose: () => {
      const preventDefault = jest.fn();
      emit('beforeunload', { preventDefault });
      return preventDefault.mock.calls.length > 0;
    },
    restore: () => {
      for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(target, key, descriptor);
        else delete target[key];
      }
    },
  };
}

const stored: NotificationPreferences = {
  categories: ['lunar'],
  lead_times: ['1d'],
  location: null,
  new_followers: true,
  photo_votes: true,
  daily_image: true,
  direct_messages: true,
};
const mutate = jest.fn();
let saving = false;
let browser: ReturnType<typeof fakeBrowser>;
/** Steps still added when the app navigated away, one entry per navigation. */
let depthOnLeave: number[];

const t = (key: string) => i18n.t(key);
const votes = () => screen.getByRole('switch', { name: t('notifications.switches.photoVotes') });
const change = () => fireEvent(votes(), 'valueChange', false);
const undo = () => fireEvent(votes(), 'valueChange', true);
const arrow = () => screen.getByRole('button', { name: t('common.back') });
const dialogTitle = () => screen.queryByText(t('notifications.leave.title'));

function renderScreen() {
  jest.mocked(useSaveNotificationPreferences).mockReturnValue({
    mutate,
    reset: jest.fn(),
    isPending: saving,
    isSuccess: false,
    isError: false,
    error: null,
  } as unknown as ReturnType<typeof useSaveNotificationPreferences>);
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <NotificationPreferencesScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('ca');
  jest.clearAllMocks();
  saving = false;
  mockFocus.focused = true;
  depthOnLeave = [];
  browser = fakeBrowser();
  jest.replaceProperty(Platform, 'OS', 'web');
  mockRouter.canGoBack.mockReturnValue(true);
  mockRouter.back.mockImplementation(() => depthOnLeave.push(browser.depth()));
  jest.mocked(useNotificationPreferences).mockReturnValue({
    data: stored,
    isPending: false,
    isError: false,
    error: null,
    refetch: jest.fn(),
  } as unknown as ReturnType<typeof useNotificationPreferences>);
});

afterEach(() => {
  browser.restore();
  jest.restoreAllMocks();
});

describe('leaving the preferences with the browser (TG-881)', () => {
  it('TG-881 adds no step to the history while nothing has changed', async () => {
    await renderScreen();

    expect(browser.depth()).toBe(0);
    expect(browser.asksOnClose()).toBe(false);
  });

  it('TG-881 adds a single step with the first change', async () => {
    await renderScreen();

    await change();
    await undo();
    await change();

    expect(browser.depth()).toBe(1);
  });

  it('TG-881 asks, and stays, when the back button is pressed with changes', async () => {
    await renderScreen();
    await change();

    await browser.pressBack();

    expect(dialogTitle()).toBeOnTheScreen();
    expect(browser.depth()).toBe(1);
    expect(votes()).not.toBeChecked();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('TG-881 keeps asking after leaving the screen and coming back with changes', async () => {
    await renderScreen();
    await change();
    await setFocus(false);
    await setFocus(true);

    await browser.pressBack();

    expect(dialogTitle()).toBeOnTheScreen();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(browser.asksOnClose()).toBe(true);
  });

  it('TG-881 leaves at once when the changes were undone', async () => {
    await renderScreen();
    await change();
    await undo();

    await browser.pressBack();

    expect(dialogTitle()).toBeNull();
    expect(browser.depth()).toBe(-1);
  });

  it('TG-881 removes its step before leaving after «leave without saving»', async () => {
    await renderScreen();
    await change();
    await fireEvent.press(arrow());

    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: t('notifications.leave.discard') }));
    });

    expect(depthOnLeave).toEqual([0]);
  });

  it('TG-881 removes its step before leaving once the changes are saved', async () => {
    mutate.mockImplementation((draft, options) => options.onSuccess(draft));
    await renderScreen();
    await change();

    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: t('notifications.save') }));
    });

    expect(depthOnLeave).toEqual([0]);
  });

  it('TG-881 removes its step before leaving with the arrow', async () => {
    await renderScreen();
    await change();
    await undo();

    await act(async () => {
      await fireEvent.press(arrow());
    });

    expect(depthOnLeave).toEqual([0]);
  });

  it('TG-881 stays without asking when back is pressed while saving', async () => {
    saving = true;
    await renderScreen();
    await change();

    await browser.pressBack();

    expect(dialogTitle()).toBeNull();
    expect(browser.depth()).toBe(1);
  });

  it('TG-881 makes the browser ask before closing or reloading with changes', async () => {
    await renderScreen();
    await change();

    expect(browser.asksOnClose()).toBe(true);
  });

  it('TG-881 leaves the history alone on a phone', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await renderScreen();

    await change();

    expect(browser.depth()).toBe(0);
    expect(browser.asksOnClose()).toBe(false);
  });
});
