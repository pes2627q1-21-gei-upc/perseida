import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { iconProps, weightOf } from '../../../../__mocks__/phosphorIcons';
import { jsonResponse, mockUserProfile } from '../../../../__mocks__/profile';
import { iconSizes } from '../../../shared/theme';
import * as tokenStorage from '../../auth/tokenStorage';
import { ProfileScreen } from '../components/ProfileScreen';

jest.mock('phosphor-react-native', () =>
  jest.requireActual('../../../../__mocks__/phosphorIcons').mockPhosphor(),
);
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
}));
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});
jest.mock('../../achievements', () => ({
  AchievementProgressSection: () => null,
  AchievementsSection: () => null,
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

afterEach(() => jest.restoreAllMocks());

// TG-938: icons in regular weight and sized with the tokens of the theme.
describe('ProfileScreen, icon of the role chip (TG-938)', () => {
  it('draws the User in regular weight, at the sm size token', async () => {
    jest
      .spyOn(tokenStorage, 'getTokens')
      .mockResolvedValue({ accessToken: 'valid-acc-123', refreshToken: 'valid-ref-123' });
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(mockUserProfile));
    const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <QueryClientProvider client={client}>
          <ProfileScreen />
        </QueryClientProvider>
      </SafeAreaProvider>,
    );
    await screen.findByText('Observador');

    expect(weightOf('User')).toBe('regular');
    expect(iconProps('User').size).toBe(iconSizes.sm);
    client.clear();
  });
});
