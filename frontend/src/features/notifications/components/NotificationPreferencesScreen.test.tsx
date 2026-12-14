import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { BackHandler, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppError } from '../../../shared/errors';
import i18n from '../../../shared/i18n';
import type { NotificationPreferences } from '../api/notificationPreferences';
import { useNotificationPreferences } from '../hooks/useNotificationPreferences';
import { useSaveNotificationPreferences } from '../hooks/useSaveNotificationPreferences';
import { NotificationPreferencesScreen } from './NotificationPreferencesScreen';

// TG-74 (task TG-677): the screen of the notification preferences, on top of the hooks of TG-676.
jest.mock('../hooks/useNotificationPreferences');
jest.mock('../hooks/useSaveNotificationPreferences');
const mockRouter = { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn() };
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => mockRouter,
    // The screen under test is always the focused one.
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});

const mockLoad = jest.mocked(useNotificationPreferences);
const mockSave = jest.mocked(useSaveNotificationPreferences);

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const t = (key: string) => i18n.t(key);
const CATEGORIES = ['lunar', 'solar', 'meteor_shower', 'launch'] as const;
const LEAD_TIMES = ['1h', '1d', '7d'] as const;
const SWITCHES = ['events', 'newFollowers', 'photoVotes', 'dailyImage', 'directMessages'] as const;
const mainSwitch = (name: (typeof SWITCHES)[number]) =>
  screen.getByRole('switch', { name: t(`notifications.switches.${name}`) });
const NOTICE_FIELDS = [
  ['newFollowers', 'new_followers'],
  ['photoVotes', 'photo_votes'],
  ['dailyImage', 'daily_image'],
  ['directMessages', 'direct_messages'],
] as const;
const category = (name: (typeof CATEGORIES)[number]) =>
  screen.getByRole('switch', { name: t(`notifications.categories.${name}`) });
const leadTime = (name: (typeof LEAD_TIMES)[number]) =>
  screen.getByRole('checkbox', { name: t(`notifications.leadTimes.${name}`) });
const saveButton = () => screen.getByRole('button', { name: t('notifications.save') });

const stored: NotificationPreferences = {
  categories: ['lunar', 'solar'],
  lead_times: ['1d'],
  location: null,
  new_followers: true,
  photo_votes: true,
  daily_image: true,
  direct_messages: true,
};

const mutate = jest.fn();
const refetch = jest.fn();
let saveState: { isPending: boolean; isSuccess: boolean; isError: boolean; error: unknown };

function loaded(data: NotificationPreferences = stored) {
  mockLoad.mockReturnValue({
    data,
    isPending: false,
    isError: false,
    error: null,
    refetch,
  } as unknown as ReturnType<typeof useNotificationPreferences>);
}

function mockSaveHook() {
  mockSave.mockReturnValue({
    mutate,
    reset: jest.fn(),
    ...saveState,
  } as unknown as ReturnType<typeof useSaveNotificationPreferences>);
}

function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <NotificationPreferencesScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('ca');
  jest.clearAllMocks();
  mockRouter.canGoBack.mockReturnValue(true);
  saveState = { isPending: false, isSuccess: false, isError: false, error: null };
  mockSaveHook();
  loaded();
});

afterEach(() => {
  jest.clearAllMocks();
  // The replaced platform and colour scheme do not reach the next test.
  jest.restoreAllMocks();
});

describe('NotificationPreferencesScreen (TG-74)', () => {
  it('TG-74 shows the title as a heading', async () => {
    await renderScreen();

    expect(screen.getByRole('header', { name: t('notifications.title') })).toBeOnTheScreen();
  });

  it('TG-74 shows one switch per category, on for the saved ones and off for the rest', async () => {
    await renderScreen();

    expect(category('lunar')).toBeChecked();
    expect(category('solar')).toBeChecked();
    expect(category('meteor_shower')).not.toBeChecked();
    expect(category('launch')).not.toBeChecked();
  });

  it('TG-880 gives every switch a touch target of 48 pt without forcing its height', async () => {
    await renderScreen();

    const switches = screen.getAllByRole('switch');
    expect(switches).toHaveLength(SWITCHES.length + CATEGORIES.length);
    for (const item of switches) {
      // A forced height draws the switch of the browser square.
      expect(item).not.toHaveStyle({ minHeight: 48 });
      const { hitSlop } = item.props;
      expect(31 + (hitSlop?.top ?? 0) + (hitSlop?.bottom ?? 0)).toBeGreaterThanOrEqual(48);
    }
  });

  it('TG-74 shows the lead times as multi-select chips, the saved ones selected', async () => {
    await renderScreen();

    expect(leadTime('1h')).not.toBeChecked();
    expect(leadTime('1d')).toBeChecked();
    expect(leadTime('7d')).not.toBeChecked();
  });

  it('TG-74 lets the person select several lead times', async () => {
    await renderScreen();

    await fireEvent.press(leadTime('1h'));
    await fireEvent.press(leadTime('7d'));

    expect(leadTime('1h')).toBeChecked();
    expect(leadTime('1d')).toBeChecked();
    expect(leadTime('7d')).toBeChecked();
  });

  it('TG-74 toggles a category with its switch', async () => {
    await renderScreen();

    await fireEvent(category('launch'), 'valueChange', true);
    expect(category('launch')).toBeChecked();

    await fireEvent(category('lunar'), 'valueChange', false);
    expect(category('lunar')).not.toBeChecked();
  });

  describe('sections (TG-880)', () => {
    const leadTimesHeader = () =>
      screen.queryByRole('header', { name: t('notifications.leadTimesTitle') });
    const categorySwitch = (name: (typeof CATEGORIES)[number]) =>
      screen.queryByRole('switch', { name: t(`notifications.categories.${name}`) });
    const sentDraft = () => mutate.mock.calls[0][0] as NotificationPreferences;

    it('TG-880 has one switch for each kind of notice, on as saved', async () => {
      loaded({ ...stored, photo_votes: false, direct_messages: false });
      await renderScreen();

      expect(mainSwitch('events')).toBeChecked();
      expect(mainSwitch('newFollowers')).toBeChecked();
      expect(mainSwitch('photoVotes')).not.toBeChecked();
      expect(mainSwitch('dailyImage')).toBeChecked();
      expect(mainSwitch('directMessages')).not.toBeChecked();
    });

    it('TG-880 hides the categories and the lead times while events are off', async () => {
      loaded({ ...stored, categories: [] });
      await renderScreen();

      expect(mainSwitch('events')).not.toBeChecked();
      for (const name of CATEGORIES) {
        expect(categorySwitch(name)).toBeNull();
      }
      expect(leadTimesHeader()).toBeNull();
      expect(screen.queryByRole('checkbox')).toBeNull();
    });

    it('TG-880 turns on the four categories and «1 dia abans» with the events', async () => {
      loaded({ ...stored, categories: [], lead_times: [] });
      await renderScreen();

      await fireEvent(mainSwitch('events'), 'valueChange', true);

      for (const name of CATEGORIES) {
        expect(category(name)).toBeChecked();
      }
      expect(leadTime('1d')).toBeChecked();
      await fireEvent.press(saveButton());
      expect([...sentDraft().categories].sort()).toEqual([...CATEGORIES].sort());
      expect(sentDraft().lead_times).toEqual(['1d']);
    });

    it('TG-880 keeps the lead times already chosen when the events are turned on', async () => {
      loaded({ ...stored, categories: [], lead_times: ['7d'] });
      await renderScreen();

      await fireEvent(mainSwitch('events'), 'valueChange', true);

      expect(leadTime('7d')).toBeChecked();
      expect(leadTime('1d')).not.toBeChecked();
    });

    it('TG-880 sends no category after turning the events off', async () => {
      await renderScreen();

      await fireEvent(mainSwitch('events'), 'valueChange', false);
      expect(leadTimesHeader()).toBeNull();
      await fireEvent.press(saveButton());

      expect(sentDraft().categories).toEqual([]);
    });

    it('TG-880 turns the events off with their last category', async () => {
      loaded({ ...stored, categories: ['lunar'] });
      await renderScreen();

      await fireEvent(category('lunar'), 'valueChange', false);

      expect(mainSwitch('events')).not.toBeChecked();
      expect(categorySwitch('lunar')).toBeNull();
      expect(leadTimesHeader()).toBeNull();
    });

    it('TG-880 gives the three lead times the same share of the width', async () => {
      await renderScreen();

      for (const name of LEAD_TIMES) {
        expect(screen.getByTestId(`lead-time-${name}`)).toHaveStyle({ flex: 1 });
      }
    });

    it('TG-880 sets the switches of the categories in from the others, as their names', async () => {
      await renderScreen();

      const nested = screen.getByTestId('event-categories');
      const { paddingLeft, paddingRight } = StyleSheet.flatten(nested.props.style);

      expect(paddingLeft).toBeGreaterThan(0);
      expect(paddingRight).toBe(paddingLeft);
    });

    it.each(NOTICE_FIELDS)('TG-880 saves the switch of %s', async (name, field) => {
      await renderScreen();

      await fireEvent(mainSwitch(name), 'valueChange', false);
      expect(mainSwitch(name)).not.toBeChecked();
      await fireEvent.press(saveButton());

      expect(sentDraft()).toEqual({ ...stored, [field]: false });
    });

    /** The row of a switch that the browser renders as its `<label>`, if it is one. */
    const labelRow = (name: (typeof SWITCHES)[number]) => {
      let node = mainSwitch(name).parent;
      while (node && node.props.role !== 'label') node = node.parent;
      return node;
    };

    it('TG-880 makes the whole row press the switch in the browser', async () => {
      // hitSlop does nothing there and the switch is 20 px high: the row is its <label>.
      jest.replaceProperty(ReactNative.Platform, 'OS', 'web');
      await renderScreen();

      for (const name of SWITCHES) {
        const row = labelRow(name);
        expect(row).toHaveStyle({ minHeight: 48 });
        expect(row).toHaveTextContent(t(`notifications.switches.${name}`));
      }
    });

    it('TG-880 leaves the row as it is on a phone, where hitSlop works', async () => {
      await renderScreen();

      expect(labelRow('events')).toBeNull();
    });

    it('TG-880 colours the thumb that is on also in the browser', async () => {
      await renderScreen();

      // react-native-web ignores thumbColor while the switch is on and paints its own teal.
      const { activeThumbColor, thumbTintColor } = mainSwitch('events').props;
      expect(activeThumbColor).toBe(thumbTintColor);
    });

    it('TG-880 paints a switch that is off in a light grey with a dark thumb', async () => {
      jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
      loaded({ ...stored, photo_votes: false });
      await renderScreen();

      const off = mainSwitch('photoVotes').props;
      expect(off.tintColor).toBe('#C3D0E2');
      expect(off.thumbTintColor).toBe('#3A4F6E');
      const on = mainSwitch('newFollowers').props;
      expect(on.onTintColor).toBe('#096AA3');
      expect(on.thumbTintColor).toBe('#FFFFFF');
    });

    it('TG-880 keeps the colours of a switch that is off on the dark theme', async () => {
      jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('dark');
      loaded({ ...stored, photo_votes: false });
      await renderScreen();

      const off = mainSwitch('photoVotes').props;
      expect(off.tintColor).toBe('#B4C6E6');
      expect(off.thumbTintColor).toBe('#22305F');
    });

    it('TG-880 no longer offers «A prop meu»', async () => {
      await renderScreen();

      expect(screen.queryByText('Prop meu')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Fes servir la meva ubicació' })).toBeNull();
    });
  });

  it('TG-74 disables «Desa» with an explanation when a category is on and no lead time is', async () => {
    await renderScreen();
    expect(screen.queryByText(t('notifications.noLeadTimesHint'))).toBeNull();

    await fireEvent.press(leadTime('1d'));

    expect(saveButton()).toBeDisabled();
    expect(screen.getByText(t('notifications.noLeadTimesHint'))).toBeOnTheScreen();
  });

  it('TG-74 does not ask for a lead time when no category is on', async () => {
    loaded({ ...stored, categories: [], lead_times: [] });
    await renderScreen();

    expect(screen.queryByText(t('notifications.noLeadTimesHint'))).toBeNull();
  });

  it('TG-74 keeps «Desa» disabled while nothing has changed', async () => {
    await renderScreen();

    expect(saveButton()).toBeDisabled();
  });

  it('TG-74 enables «Desa» after a change and disables it again when the change is undone', async () => {
    await renderScreen();

    await fireEvent(category('launch'), 'valueChange', true);
    expect(saveButton()).not.toBeDisabled();

    await fireEvent(category('launch'), 'valueChange', false);
    expect(saveButton()).toBeDisabled();
  });

  it('TG-74 saves the draft when «Desa» is pressed', async () => {
    await renderScreen();
    await fireEvent(category('launch'), 'valueChange', true);
    await fireEvent.press(leadTime('7d'));

    await fireEvent.press(saveButton());

    expect(mutate).toHaveBeenCalledTimes(1);
    const sent = mutate.mock.calls[0][0] as NotificationPreferences;
    expect([...sent.categories].sort()).toEqual(['launch', 'lunar', 'solar']);
    expect([...sent.lead_times].sort()).toEqual(['1d', '7d']);
  });

  it('TG-74 shows the saving state and does not allow a second save meanwhile', async () => {
    saveState = { ...saveState, isPending: true };
    mockSaveHook();
    await renderScreen();
    await fireEvent(category('launch'), 'valueChange', true);

    expect(screen.getByText(t('notifications.saving'))).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: t('notifications.saving') })).toBeDisabled();
  });

  describe('leaving the screen (TG-881)', () => {
    const back = () => screen.getByRole('button', { name: t('common.back') });
    const dialogTitle = () => screen.queryByText(t('notifications.leave.title'));
    const answer = (name: 'keep' | 'discard') =>
      screen.getByRole('button', { name: t(`notifications.leave.${name}`) });
    const change = () => fireEvent(mainSwitch('photoVotes'), 'valueChange', false);
    /** The handler the screen gave to the back button of Android. */
    let androidBack: () => unknown;

    beforeEach(() => {
      jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
        androidBack = handler as () => unknown;
        return { remove: jest.fn() };
      });
    });

    afterEach(() => jest.restoreAllMocks());

    it.each(['the arrow', 'the button of Android'])(
      'TG-881 does not leave with %s while the changes are being saved',
      async (way) => {
        // The request is already sent: «leave without saving» could not stop it.
        saveState = { ...saveState, isPending: true };
        mockSaveHook();
        await renderScreen();
        await change();

        if (way === 'the arrow') await fireEvent.press(back());
        else
          await act(() => {
            expect(androidBack()).toBe(true);
          });

        expect(dialogTitle()).toBeNull();
        expect(mockRouter.back).not.toHaveBeenCalled();
        expect(mockRouter.replace).not.toHaveBeenCalled();
      },
    );

    it('TG-881 goes back at once when nothing has changed', async () => {
      await renderScreen();

      await fireEvent.press(back());

      expect(mockRouter.back).toHaveBeenCalledTimes(1);
      expect(dialogTitle()).toBeNull();
    });

    it('TG-881 goes to the profile when there is nowhere to go back to', async () => {
      mockRouter.canGoBack.mockReturnValue(false);
      await renderScreen();

      await fireEvent.press(back());

      expect(mockRouter.replace).toHaveBeenCalledWith('/profile');
      expect(mockRouter.back).not.toHaveBeenCalled();
    });

    it('TG-881 asks before leaving with changes not saved', async () => {
      await renderScreen();
      await change();

      await fireEvent.press(back());

      expect(dialogTitle()).toBeOnTheScreen();
      expect(screen.getByText(t('notifications.leave.message'))).toBeOnTheScreen();
      expect(mockRouter.back).not.toHaveBeenCalled();
    });

    it('TG-881 stays with the changes on «Continua editant»', async () => {
      await renderScreen();
      await change();
      await fireEvent.press(back());

      await fireEvent.press(answer('keep'));

      expect(dialogTitle()).toBeNull();
      expect(mainSwitch('photoVotes')).not.toBeChecked();
      expect(mockRouter.back).not.toHaveBeenCalled();
    });

    it('TG-881 leaves and forgets the changes on «Surt sense desar»', async () => {
      await renderScreen();
      await change();
      await fireEvent.press(back());

      await fireEvent.press(answer('discard'));

      expect(mockRouter.back).toHaveBeenCalledTimes(1);
      expect(dialogTitle()).toBeNull();
      // The tabs keep the screen mounted: coming back shows what is saved.
      expect(mainSwitch('photoVotes')).toBeChecked();
      expect(mutate).not.toHaveBeenCalled();
    });

    it('TG-881 does the same with the back button of Android', async () => {
      await renderScreen();
      await change();

      let handled: unknown;
      await act(async () => {
        handled = androidBack();
      });

      expect(handled).toBe(true);
      expect(dialogTitle()).toBeOnTheScreen();
    });

    it('TG-881 goes back after saving, with no message', async () => {
      await renderScreen();
      await change();
      await fireEvent.press(saveButton());
      expect(mockRouter.back).not.toHaveBeenCalled();

      const sent = mutate.mock.calls[0][0] as NotificationPreferences;
      await act(async () => mutate.mock.calls[0][1].onSuccess(sent));

      expect(mockRouter.back).toHaveBeenCalledTimes(1);
      expect(mainSwitch('photoVotes')).not.toBeChecked();
      expect(dialogTitle()).toBeNull();
    });

    it.each(['loading', 'error'])('TG-881 can go back while %s', async (state) => {
      mockLoad.mockReturnValue({
        data: undefined,
        isPending: state === 'loading',
        isError: state === 'error',
        error:
          state === 'error'
            ? new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true })
            : null,
        refetch,
      } as unknown as ReturnType<typeof useNotificationPreferences>);
      await renderScreen();

      await fireEvent.press(back());

      expect(mockRouter.back).toHaveBeenCalledTimes(1);
    });
  });

  it('TG-74 shows a translated alert when saving fails and keeps the draft', async () => {
    saveState = {
      ...saveState,
      isError: true,
      error: new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true }),
    };
    mockSaveHook();
    await renderScreen();
    await fireEvent(category('launch'), 'valueChange', true);
    await fireEvent.press(leadTime('7d'));

    expect(screen.getByRole('alert')).toHaveTextContent(t('errors.NETWORK_ERROR'));
    expect(category('launch')).toBeChecked();
    expect(leadTime('7d')).toBeChecked();
    expect(saveButton()).not.toBeDisabled();
  });

  it('TG-74 falls back to the final generic message for an unknown code that is not retryable', async () => {
    saveState = {
      ...saveState,
      isError: true,
      error: new AppError({
        kind: 'http',
        status: 409,
        code: 'SOME_UNKNOWN_CODE',
        retryable: false,
      }),
    };
    mockSaveHook();
    await renderScreen();

    expect(screen.getByRole('alert')).toHaveTextContent(t('errors.GENERIC_FINAL'));
  });

  it('TG-74 shows the loading state until the preferences arrive', async () => {
    mockLoad.mockReturnValue({
      data: undefined,
      isPending: true,
      isError: false,
      error: null,
      refetch,
    } as unknown as ReturnType<typeof useNotificationPreferences>);
    await renderScreen();

    expect(screen.getByLabelText(t('notifications.loadingLabel'))).toBeOnTheScreen();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('TG-74 shows the error of the load with «Torna-ho a provar», and retrying refetches', async () => {
    mockLoad.mockReturnValue({
      data: undefined,
      isPending: false,
      isError: true,
      error: new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true }),
      refetch,
    } as unknown as ReturnType<typeof useNotificationPreferences>);
    await renderScreen();

    expect(screen.queryByRole('switch')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: t('notifications.retry') }));

    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it.each(['ca', 'es', 'en'])('TG-74 has no raw i18n key on the screen in %s', async (language) => {
    await i18n.changeLanguage(language);
    await renderScreen();

    expect(screen.queryByText(/notifications\./)).toBeNull();
    expect(screen.getByRole('header', { name: t('notifications.title') })).toBeOnTheScreen();
  });
});
