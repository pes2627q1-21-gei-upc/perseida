import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, mockUserProfile } from '../../../__mocks__/profile';
import PanelLayout from '../../app/(admin)/panel/_layout';
import { queryClient as sharedQueryClient } from '../../shared/api/queryClient';
import i18n from '../../shared/i18n';
import * as getCurrentUserModule from '../auth/api/getCurrentUser';
import * as refreshTokenModule from '../auth/api/refreshToken';
import * as tokenStorage from '../auth/tokenStorage';
import { saveLanguage } from '../language/languageStorage';

// The routes of the panel are what the layout's Slot draws: a stand-in shows when it does.
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn() }),
  usePathname: () => '/panel',
  Slot: () => {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return <Text>Ruta del panell</Text>;
  },
}));

// SecureStore is native: an in-memory map stands in for the device storage (the saved language).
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

beforeEach(() => {
  sharedQueryClient.clear();
});

afterEach(async () => {
  jest.restoreAllMocks();
  sharedQueryClient.clear();
  // Nothing saved at the start of each test, and the tests run in Catalan.
  await jest.requireMock('expo-secure-store').deleteItemAsync('perseida.language');
  await act(async () => {
    await i18n.changeLanguage('ca');
  });
});

async function renderLayout(role: 'user' | 'admin') {
  jest
    .spyOn(tokenStorage, 'getTokens')
    .mockResolvedValue({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  jest.spyOn(refreshTokenModule, 'refreshSession').mockResolvedValue(null);
  jest.spyOn(getCurrentUserModule, 'getCurrentUser').mockResolvedValue({
    id: '01a1bd9a-0000-7000-8000-0000000000aa',
    email: 'ana@example.com',
    display_name: 'Ana',
    avatar_url: null,
    preferred_language: 'ca',
    role,
    created_at: '2026-10-30T09:15:00Z',
  });

  await act(async () => {
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <PanelLayout />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );
  });
}

describe('panel layout (src/app/(admin)/panel)', () => {
  it('draws its routes only through the access gate', async () => {
    await renderLayout('user');

    // A plain user gets «sense accés»: the route behind the gate is not drawn.
    expect(await screen.findByText('Sense accés')).toBeOnTheScreen();
    expect(screen.queryByText('Ruta del panell')).not.toBeOnTheScreen();
  });

  it('draws the route of an admin inside the shell, under the top bar (TG-77 criteri 6)', async () => {
    await renderLayout('admin');

    expect(await screen.findByText('Ruta del panell')).toBeOnTheScreen();
    expect(screen.getByText('Perseida')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Tanca la sessió' })).toBeOnTheScreen();
  });
});

// TG-95 criteri 3: the panel remembers the language, as the app does (TG-92 criteri 5).
describe('panel layout remembers the language (TG-95 criteri 3)', () => {
  it('TG-95 Criteri 3: with the session ready it applies the language last saved on the device', async () => {
    await saveLanguage('es');
    // The account does not answer yet: the saved language does not wait for it.
    jest.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => undefined));

    await renderLayout('admin');

    expect(await screen.findByRole('button', { name: 'Cierra la sesión' })).toBeOnTheScreen();
    expect(i18n.language).toBe('es');
  });

  it('TG-95 Criteri 3: the language of the account wins over the one saved on the device', async () => {
    await saveLanguage('es');
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        jsonResponse({ ...mockUserProfile, preferred_language: 'en' }),
      );

    await renderLayout('admin');

    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeOnTheScreen();
    expect(i18n.language).toBe('en');
  });
});
