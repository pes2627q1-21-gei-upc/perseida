import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, mockUserProfile } from '../../../../__mocks__/profile';
import { AdminShell } from './AdminShell';

jest.mock('phosphor-react-native', () =>
  jest.requireActual('../../../../__mocks__/phosphorIcons').mockPhosphor(),
);
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/panel/usuaris',
}));
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

afterEach(() => jest.restoreAllMocks());

// TG-938: the back arrow is the caret of the rest of the app's navigation.
describe('AdminShell, back icon (TG-938)', () => {
  it('draws the back button with a CaretLeft, not an ArrowLeft', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(mockUserProfile));
    await render(
      <QueryClientProvider client={new QueryClient()}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <AdminShell>
            <Text>contingut</Text>
          </AdminShell>
        </SafeAreaProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByRole('button', { name: "Torna a l'inici del panell" })).toBeOnTheScreen();
    expect(screen.getByTestId('icon-CaretLeft', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('icon-ArrowLeft', { includeHiddenElements: true })).toBeNull();
  });
});
