import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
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
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  getForegroundPermissionsAsync: jest.fn(),
}));

const permission = jest.mocked(Location.requestForegroundPermissionsAsync);
const position = jest.mocked(Location.getCurrentPositionAsync);
const BARCELONA = { latitude: 41.3874, longitude: 2.1686 };
const useLocation = () =>
  screen.getByRole('button', { name: t('notifications.proximity.useLocation') });

const mockLoad = jest.mocked(useNotificationPreferences);
const mockSave = jest.mocked(useSaveNotificationPreferences);

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const t = (key: string) => i18n.t(key);
const CATEGORIES = ['lunar', 'solar', 'meteor_shower', 'launch'] as const;
const LEAD_TIMES = ['1h', '1d', '7d'] as const;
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
  saveState = { isPending: false, isSuccess: false, isError: false, error: null };
  mockSaveHook();
  loaded();
});

afterEach(() => jest.clearAllMocks());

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

  it('TG-74 gives every switch a touch target of at least 48 pt', async () => {
    await renderScreen();

    for (const name of CATEGORIES) {
      expect(category(name)).toHaveStyle({ minHeight: 48 });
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

  it('TG-74 disables the lead times with an explanation when no category is on', async () => {
    loaded({ ...stored, categories: [] });
    await renderScreen();

    for (const name of LEAD_TIMES) {
      expect(leadTime(name)).toBeDisabled();
    }
    expect(screen.getByText(t('notifications.noCategoriesHint'))).toBeOnTheScreen();
  });

  it('TG-74 disables the lead times as soon as the last category is turned off', async () => {
    loaded({ ...stored, categories: ['lunar'] });
    await renderScreen();
    expect(leadTime('1d')).not.toBeDisabled();
    expect(screen.queryByText(t('notifications.noCategoriesHint'))).toBeNull();

    await fireEvent(category('lunar'), 'valueChange', false);

    expect(leadTime('1d')).toBeDisabled();
    expect(screen.getByText(t('notifications.noCategoriesHint'))).toBeOnTheScreen();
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

  it('TG-74 saves the draft, with the location the API gave, when «Desa» is pressed', async () => {
    const place = { latitude: 41.3874, longitude: 2.1686, radius_km: 50 };
    loaded({ ...stored, location: place });
    await renderScreen();
    await fireEvent(category('launch'), 'valueChange', true);
    await fireEvent.press(leadTime('7d'));

    await fireEvent.press(saveButton());

    expect(mutate).toHaveBeenCalledTimes(1);
    const sent = mutate.mock.calls[0][0] as NotificationPreferences;
    expect([...sent.categories].sort()).toEqual(['launch', 'lunar', 'solar']);
    expect([...sent.lead_times].sort()).toEqual(['1d', '7d']);
    expect(sent.location).toEqual(place);
  });

  it('TG-74 shows the saving state and does not allow a second save meanwhile', async () => {
    saveState = { ...saveState, isPending: true };
    mockSaveHook();
    await renderScreen();
    await fireEvent(category('launch'), 'valueChange', true);

    expect(screen.getByText(t('notifications.saving'))).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: t('notifications.saving') })).toBeDisabled();
  });

  it('TG-74 announces the saved state in a polite live region, with no timer', async () => {
    jest.useFakeTimers();
    try {
      saveState = { ...saveState, isSuccess: true };
      mockSaveHook();
      await renderScreen();

      const saved = screen.getByText(t('notifications.saved'));
      expect(saved).toBeOnTheScreen();
      expect(saved.props.accessibilityLiveRegion).toBe('polite');

      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });
      expect(screen.getByText(t('notifications.saved'))).toBeOnTheScreen();
    } finally {
      jest.useRealTimers();
    }
  });

  it('TG-74 hides the saved state when the person changes something again', async () => {
    saveState = { ...saveState, isSuccess: true };
    mockSaveHook();
    const reset = jest.fn();
    mockSave.mockReturnValue({
      mutate,
      reset,
      ...saveState,
    } as unknown as ReturnType<typeof useSaveNotificationPreferences>);
    await renderScreen();
    expect(screen.getByText(t('notifications.saved'))).toBeOnTheScreen();

    await fireEvent(category('launch'), 'valueChange', true);

    await waitFor(() => expect(reset).toHaveBeenCalled());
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

  describe('proximity (TG-678)', () => {
    it('shows the proximity filter, not just a reserved slot', async () => {
      await renderScreen();

      expect(screen.getByText(t('notifications.proximity.title'))).toBeOnTheScreen();
      expect(useLocation()).toBeOnTheScreen();
    });

    it('enables «Desa» when the location is granted and sends it with a radius of 100 km', async () => {
      permission.mockResolvedValue({ status: 'granted' } as Location.LocationPermissionResponse);
      position.mockResolvedValue({ coords: BARCELONA, timestamp: 0 } as Location.LocationObject);
      await renderScreen();
      expect(saveButton()).toBeDisabled();

      await fireEvent.press(useLocation());
      await waitFor(() => expect(saveButton()).not.toBeDisabled());
      await fireEvent.press(saveButton());

      const sent = mutate.mock.calls[0][0] as NotificationPreferences;
      expect(sent.location).toEqual({ ...BARCELONA, radius_km: 100 });
    });

    it('sends the new radius of the saved place', async () => {
      loaded({ ...stored, location: { ...BARCELONA, radius_km: 100 } });
      await renderScreen();

      await fireEvent.press(
        screen.getByRole('radio', { name: t('notifications.proximity.radius.500') }),
      );
      await fireEvent.press(saveButton());

      const sent = mutate.mock.calls[0][0] as NotificationPreferences;
      expect(sent.location).toEqual({ ...BARCELONA, radius_km: 500 });
    });

    it('sends «location: null» after «Treu el filtre»', async () => {
      loaded({ ...stored, location: { ...BARCELONA, radius_km: 50 } });
      await renderScreen();

      await fireEvent.press(
        screen.getByRole('button', { name: t('notifications.proximity.clear') }),
      );
      expect(saveButton()).not.toBeDisabled();
      await fireEvent.press(saveButton());

      const sent = mutate.mock.calls[0][0] as NotificationPreferences;
      expect(sent.location).toBeNull();
    });

    it('can still be saved without a filter when the permission is denied', async () => {
      permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
      await renderScreen();

      await fireEvent.press(useLocation());
      expect(await screen.findByText(t('notifications.proximity.denied'))).toBeOnTheScreen();
      expect(saveButton()).toBeDisabled();

      await fireEvent(category('launch'), 'valueChange', true);
      await fireEvent.press(saveButton());

      const sent = mutate.mock.calls[0][0] as NotificationPreferences;
      expect(sent.location).toBeNull();
      expect(sent.categories).toContain('launch');
    });
  });

  it.each(['ca', 'es', 'en'])('TG-74 has no raw i18n key on the screen in %s', async (language) => {
    await i18n.changeLanguage(language);
    await renderScreen();

    expect(screen.queryByText(/notifications\./)).toBeNull();
    expect(screen.getByRole('header', { name: t('notifications.title') })).toBeOnTheScreen();
  });
});
