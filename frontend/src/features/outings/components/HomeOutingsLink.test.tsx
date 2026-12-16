import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { BottomTabBarHeightContext } from 'expo-router/tabs';
import type { ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { apodImage, jsonResponse } from '../../../../__mocks__/apod';
import { mockUserProfile } from '../../../../__mocks__/profile';
import GamificationScreen from '../../../app/(app)/gamification';
import HomeScreen from '../../../app/(app)/index';
import { saveTokens } from '../../auth/tokenStorage';
import { ProfileScreen } from '../../profile/components/ProfileScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

jest.mock('../../events/hooks/useEvents', () => ({
  useActiveEvents: () => ({ data: [], isLoading: false }),
  useMapEvents: () => ({ data: { active: [], upcoming: [], all: [] }, isLoading: false }),
}));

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

let client: QueryClient;

function renderWithProviders(ui: ReactNode) {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <BottomTabBarHeightContext.Provider value={64}>
        <QueryClientProvider client={client}>{ui}</QueryClientProvider>
      </BottomTabBarHeightContext.Provider>
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('Navigation shortcuts relocated by the home feed (TG-629, TG-860)', () => {
  it('opens /apod from the APOD card on the home feed', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname } = new URL(input instanceof Request ? input.url : String(input));
      if (pathname === '/api/apod') return jsonResponse(apodImage);
      if (pathname === '/api/users/me') return jsonResponse(mockUserProfile);
      return jsonResponse({ items: [], next_cursor: null });
    });

    await renderWithProviders(<HomeScreen />);

    await fireEvent.press(await screen.findByText(apodImage.title));

    expect(mockRouter.push).toHaveBeenCalledWith('/apod');
  });

  it('opens /quiz from the Gamification tab', async () => {
    await renderWithProviders(<GamificationScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Pregunta del dia' }));

    expect(mockRouter.push).toHaveBeenCalledWith('/quiz');
  });

  it('opens /outings from the Profile screen', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname } = new URL(input instanceof Request ? input.url : String(input));
      if (pathname === '/api/users/me') return jsonResponse(mockUserProfile);
      return jsonResponse({ followers: 0, following: 0 });
    });

    await renderWithProviders(<ProfileScreen />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Les meves sortides' }));

    expect(mockRouter.push).toHaveBeenCalledWith('/outings');
  });
});
