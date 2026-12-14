import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, mockUserProfile } from '../../../../__mocks__/profile';
import NotificationPreferencesRoute from '../../../app/(app)/notification-preferences';
import ProfileRoute from '../../../app/(app)/profile';
import * as tokenStorage from '../../auth/tokenStorage';
import { useNotificationPreferences } from '../../notifications/hooks/useNotificationPreferences';
import { useSaveNotificationPreferences } from '../../notifications/hooks/useSaveNotificationPreferences';

// TG-74 (task TG-677): with the real router, the «Notificacions» button of the profile reaches
// the screen of the preferences, and the route only renders that screen.
jest.mock('../../notifications/hooks/useNotificationPreferences');
jest.mock('../../notifications/hooks/useSaveNotificationPreferences');
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});
jest.mock('../../achievements', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    AchievementProgressSection: () => <Text>achievement-progress-section</Text>,
    AchievementsSection: () => <Text>achievements-section</Text>,
  };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function withProviders(Screen: () => React.JSX.Element) {
  return function Wrapped() {
    return (
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <QueryClientProvider client={new QueryClient()}>
          <Screen />
        </QueryClientProvider>
      </SafeAreaProvider>
    );
  };
}

beforeEach(() => {
  jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue({
    accessToken: 'valid-acc',
    refreshToken: 'valid-ref',
  });
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(mockUserProfile));
  jest.mocked(useNotificationPreferences).mockReturnValue({
    data: {
      categories: ['lunar'],
      lead_times: ['1d'],
      location: null,
      new_followers: true,
      photo_votes: true,
      daily_image: true,
      direct_messages: true,
    },
    isPending: false,
    isError: false,
    error: null,
    refetch: jest.fn(),
  } as unknown as ReturnType<typeof useNotificationPreferences>);
  jest.mocked(useSaveNotificationPreferences).mockReturnValue({
    mutate: jest.fn(),
    reset: jest.fn(),
    isPending: false,
    isSuccess: false,
    isError: false,
    error: null,
  } as unknown as ReturnType<typeof useSaveNotificationPreferences>);
});

afterEach(() => jest.restoreAllMocks());

describe('Route of the notification preferences (TG-74)', () => {
  it('TG-74 the «Notificacions» button of the profile opens the preferences screen', async () => {
    const app = await renderRouter(
      {
        '(app)/profile': withProviders(ProfileRoute),
        '(app)/notification-preferences': withProviders(NotificationPreferencesRoute),
      },
      { initialUrl: '/profile' },
    );

    await fireEvent.press(await screen.findByRole('button', { name: 'Notificacions' }));

    expect(app.getPathname()).toBe('/notification-preferences');
    expect(await screen.findByRole('switch', { name: 'Pluja de meteors' })).toBeOnTheScreen();
  });

  it('TG-74 the route only renders the screen of the feature', async () => {
    await renderRouter(
      { '(app)/notification-preferences': withProviders(NotificationPreferencesRoute) },
      { initialUrl: '/notification-preferences' },
    );

    // Events and its four categories, plus the four other notices (TG-880).
    expect(await screen.findAllByRole('switch')).toHaveLength(9);
  });

  const openFromProfile = async () => {
    const app = await renderRouter(
      {
        '(app)/profile': withProviders(ProfileRoute),
        '(app)/notification-preferences': withProviders(NotificationPreferencesRoute),
      },
      { initialUrl: '/profile' },
    );
    await fireEvent.press(await screen.findByRole('button', { name: 'Notificacions' }));
    return app;
  };

  it('TG-881 the arrow goes back to the profile', async () => {
    const app = await openFromProfile();

    await fireEvent.press(await screen.findByRole('button', { name: 'Torna' }));

    expect(app.getPathname()).toBe('/profile');
  });

  it('TG-881 saving goes back to the profile', async () => {
    const mutate = jest.fn((draft, options) => options.onSuccess(draft));
    jest.mocked(useSaveNotificationPreferences).mockReturnValue({
      mutate,
      reset: jest.fn(),
      isPending: false,
      isError: false,
      error: null,
    } as unknown as ReturnType<typeof useSaveNotificationPreferences>);
    const app = await openFromProfile();

    await fireEvent(
      await screen.findByRole('switch', { name: 'Nous seguidors' }),
      'valueChange',
      false,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Desa' }));

    expect(app.getPathname()).toBe('/profile');
  });
});
