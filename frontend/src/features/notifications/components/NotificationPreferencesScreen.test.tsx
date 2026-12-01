import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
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
  it('TG-74 shows the title as a heading', () => {
    renderScreen();

    expect(screen.getByRole('header', { name: t('notifications.title') })).toBeOnTheScreen();
  });

  it('TG-74 shows one switch per category, on for the saved ones and off for the rest', () => {
    renderScreen();

    expect(category('lunar')).toBeChecked();
    expect(category('solar')).toBeChecked();
    expect(category('meteor_shower')).not.toBeChecked();
    expect(category('launch')).not.toBeChecked();
  });

  it('TG-74 gives every switch a touch target of at least 48 pt', () => {
    renderScreen();

    for (const name of CATEGORIES) {
      expect(category(name)).toHaveStyle({ minHeight: 48 });
    }
  });

  it('TG-74 shows the lead times as multi-select chips, the saved ones selected', () => {
    renderScreen();

    expect(leadTime('1h')).not.toBeChecked();
    expect(leadTime('1d')).toBeChecked();
    expect(leadTime('7d')).not.toBeChecked();
  });

  it('TG-74 lets the person select several lead times', () => {
    renderScreen();

    fireEvent.press(leadTime('1h'));
    fireEvent.press(leadTime('7d'));

    expect(leadTime('1h')).toBeChecked();
    expect(leadTime('1d')).toBeChecked();
    expect(leadTime('7d')).toBeChecked();
  });

  it('TG-74 toggles a category with its switch', () => {
    renderScreen();

    fireEvent(category('launch'), 'valueChange', true);
    expect(category('launch')).toBeChecked();

    fireEvent(category('lunar'), 'valueChange', false);
    expect(category('lunar')).not.toBeChecked();
  });

  it('TG-74 disables the lead times with an explanation when no category is on', () => {
    loaded({ ...stored, categories: [] });
    renderScreen();

    for (const name of LEAD_TIMES) {
      expect(leadTime(name)).toBeDisabled();
    }
    expect(screen.getByText(t('notifications.noCategoriesHint'))).toBeOnTheScreen();
  });

  it('TG-74 disables the lead times as soon as the last category is turned off', () => {
    loaded({ ...stored, categories: ['lunar'] });
    renderScreen();
    expect(leadTime('1d')).not.toBeDisabled();
    expect(screen.queryByText(t('notifications.noCategoriesHint'))).toBeNull();

    fireEvent(category('lunar'), 'valueChange', false);

    expect(leadTime('1d')).toBeDisabled();
    expect(screen.getByText(t('notifications.noCategoriesHint'))).toBeOnTheScreen();
  });

  it('TG-74 keeps «Desa» disabled while nothing has changed', () => {
    renderScreen();

    expect(saveButton()).toBeDisabled();
  });

  it('TG-74 enables «Desa» after a change and disables it again when the change is undone', () => {
    renderScreen();

    fireEvent(category('launch'), 'valueChange', true);
    expect(saveButton()).not.toBeDisabled();

    fireEvent(category('launch'), 'valueChange', false);
    expect(saveButton()).toBeDisabled();
  });

  it('TG-74 saves the draft, with the location the API gave, when «Desa» is pressed', () => {
    const place = { latitude: 41.3874, longitude: 2.1686, radius_km: 50 };
    loaded({ ...stored, location: place });
    renderScreen();
    fireEvent(category('launch'), 'valueChange', true);
    fireEvent.press(leadTime('7d'));

    fireEvent.press(saveButton());

    expect(mutate).toHaveBeenCalledTimes(1);
    const sent = mutate.mock.calls[0][0] as NotificationPreferences;
    expect([...sent.categories].sort()).toEqual(['launch', 'lunar', 'solar']);
    expect([...sent.lead_times].sort()).toEqual(['1d', '7d']);
    expect(sent.location).toEqual(place);
  });

  it('TG-74 shows the saving state and does not allow a second save meanwhile', () => {
    saveState = { ...saveState, isPending: true };
    mockSaveHook();
    renderScreen();
    fireEvent(category('launch'), 'valueChange', true);

    expect(screen.getByText(t('notifications.saving'))).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: t('notifications.saving') })).toBeDisabled();
  });

  it('TG-74 announces the saved state in a polite live region, with no timer', () => {
    jest.useFakeTimers();
    saveState = { ...saveState, isSuccess: true };
    mockSaveHook();
    renderScreen();

    const saved = screen.getByText(t('notifications.saved'));
    expect(saved).toBeOnTheScreen();
    expect(saved.props.accessibilityLiveRegion).toBe('polite');

    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(screen.getByText(t('notifications.saved'))).toBeOnTheScreen();
    jest.useRealTimers();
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
    renderScreen();
    expect(screen.getByText(t('notifications.saved'))).toBeOnTheScreen();

    fireEvent(category('launch'), 'valueChange', true);

    await waitFor(() => expect(reset).toHaveBeenCalled());
  });

  it('TG-74 shows a translated alert when saving fails and keeps the draft', () => {
    saveState = {
      ...saveState,
      isError: true,
      error: new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true }),
    };
    mockSaveHook();
    renderScreen();
    fireEvent(category('launch'), 'valueChange', true);
    fireEvent.press(leadTime('7d'));

    expect(screen.getByRole('alert')).toHaveTextContent(t('notifications.saveError'));
    expect(category('launch')).toBeChecked();
    expect(leadTime('7d')).toBeChecked();
    expect(saveButton()).not.toBeDisabled();
  });

  it('TG-74 shows the loading state until the preferences arrive', () => {
    mockLoad.mockReturnValue({
      data: undefined,
      isPending: true,
      isError: false,
      error: null,
      refetch,
    } as unknown as ReturnType<typeof useNotificationPreferences>);
    renderScreen();

    expect(screen.getByLabelText(t('notifications.loadingLabel'))).toBeOnTheScreen();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('TG-74 shows the error of the load with «Torna-ho a provar», and retrying refetches', () => {
    mockLoad.mockReturnValue({
      data: undefined,
      isPending: false,
      isError: true,
      error: new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true }),
      refetch,
    } as unknown as ReturnType<typeof useNotificationPreferences>);
    renderScreen();

    expect(screen.queryByRole('switch')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: t('notifications.retry') }));

    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('TG-74 reserves an empty slot for the proximity settings (TG-678)', () => {
    renderScreen();

    expect(screen.getByTestId('notification-proximity-slot')).toBeOnTheScreen();
  });

  it.each(['ca', 'es', 'en'])('TG-74 has no raw i18n key on the screen in %s', async (language) => {
    await i18n.changeLanguage(language);
    renderScreen();

    expect(screen.queryByText(/notifications\./)).toBeNull();
    expect(screen.getByRole('header', { name: t('notifications.title') })).toBeOnTheScreen();
  });
});
