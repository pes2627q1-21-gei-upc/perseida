import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse } from '../../../../__mocks__/apod';
import i18n from '../../../shared/i18n';
import { saveTokens } from '../../auth/tokenStorage';
import type { NotificationPreferences } from '../api/notificationPreferences';
import { NotificationPreferencesScreen } from './NotificationPreferencesScreen';

// TG-881 (review of PR #311): the screen on top of the real hooks, with a PUT that does not
// answer yet. A change made meanwhile must not make the screen forget that it is saving.

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});
const mockRouter = { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn() };
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => mockRouter,
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});

const stored: NotificationPreferences = {
  categories: ['lunar'],
  lead_times: ['1d'],
  location: null,
  new_followers: true,
  photo_votes: true,
  daily_image: true,
  direct_messages: true,
};

const t = (key: string) => i18n.t(key);
const notice = (name: 'photoVotes' | 'dailyImage') =>
  screen.getByRole('switch', { name: t(`notifications.switches.${name}`) });

let client: QueryClient;
/** Answers the PUT, which stays pending until then. */
let answerSave: () => void;

async function renderAndSave() {
  await render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <NotificationPreferencesScreen />
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole('switch', { name: t('notifications.switches.photoVotes') });
  await fireEvent(notice('photoVotes'), 'valueChange', false);
  await fireEvent.press(screen.getByRole('button', { name: t('notifications.save') }));
  await screen.findByRole('button', { name: t('notifications.saving') });
}

beforeEach(async () => {
  await i18n.changeLanguage('ca');
  jest.clearAllMocks();
  mockRouter.canGoBack.mockReturnValue(true);
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const { method } = input as Request;
    if (method !== 'PUT') return Promise.resolve(jsonResponse(stored));
    return new Promise((resolve) => {
      answerSave = () => resolve(jsonResponse({ ...stored, photo_votes: false }));
    });
  });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('changing the preferences while they are being saved (TG-881)', () => {
  it('TG-881 disables every switch and lead time until the answer arrives', async () => {
    await renderAndSave();

    for (const item of screen.getAllByRole('switch')) expect(item).toBeDisabled();
    for (const item of screen.getAllByRole('checkbox')) expect(item).toBeDisabled();
  });

  it('TG-881 still does not let the person leave after touching another switch', async () => {
    await renderAndSave();

    await fireEvent(notice('dailyImage'), 'valueChange', false);
    await fireEvent.press(screen.getByRole('button', { name: t('common.back') }));

    expect(screen.queryByText(t('notifications.leave.title'))).toBeNull();
    expect(mockRouter.back).not.toHaveBeenCalled();

    // The save was still being followed: the screen leaves by itself once it is done.
    await act(async () => answerSave());
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
  });
});
