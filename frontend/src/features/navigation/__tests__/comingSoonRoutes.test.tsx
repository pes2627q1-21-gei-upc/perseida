import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { BottomTabBarHeightContext } from 'expo-router/tabs';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import HomeScreen from '../../../app/(app)/index';
import ProfileRoute from '../../../app/(app)/profile';
import { spacing } from '../../../shared/theme';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn() }) }));
jest.mock('../../profile', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { ProfileScreen: () => <MockText>profile-screen</MockText> };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

let queryClient: QueryClient;

function renderRoute(Route: () => React.JSX.Element) {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <Route />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  queryClient.clear();
  mockPush.mockClear();
  jest.restoreAllMocks();
});

describe('Tab routes (TG-385 #388)', () => {
  it('home renders the community feed screen (TG-860)', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <QueryClientProvider client={queryClient}>
          <HomeScreen />
        </QueryClientProvider>
      </SafeAreaProvider>,
    );

    expect(screen.getByTestId('home-screen')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Perseida' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Nova publicació' })).toBeOnTheScreen();
  });

  it('profile renders the profile feature screen', async () => {
    await renderRoute(ProfileRoute);

    expect(screen.getByText('profile-screen')).toBeOnTheScreen();
  });

  it('the home feed keeps its list clear of the floating tab bar (TG-385 criteri 5, TG-860)', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <QueryClientProvider client={queryClient}>
          <BottomTabBarHeightContext.Provider value={83}>
            <HomeScreen />
          </BottomTabBarHeightContext.Provider>
        </QueryClientProvider>
      </SafeAreaProvider>,
    );

    const list = screen.getByLabelText('Publicacions de la comunitat');
    expect(StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom).toBe(
      83 + spacing.lg,
    );
  });
});
