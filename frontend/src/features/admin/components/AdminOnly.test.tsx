import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

// Texts in Catalan, the language of the tests (jest.setup.js).
let mockUser: { role: 'user' | 'moderator' | 'admin' } | undefined;
jest.mock('../../auth/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ data: mockUser }),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: jest.fn() }) }));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

// Imported inside each test so a missing module fails that test (red), not the whole file.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const load = (): typeof import('./AdminOnly') => require('./AdminOnly');

async function renderGuarded() {
  const { AdminOnly } = load();
  await act(async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <AdminOnly>
            <Text>{"Contingut d'administrador"}</Text>
          </AdminOnly>
        </SafeAreaProvider>
      </QueryClientProvider>,
    );
  });
}

afterEach(() => {
  mockUser = undefined;
});

describe('AdminOnly (TG-78 TG-691, only admins see the users pages)', () => {
  it('shows its children to an admin', async () => {
    mockUser = { role: 'admin' };

    await renderGuarded();

    expect(screen.getByText("Contingut d'administrador")).toBeOnTheScreen();
    expect(screen.queryByText('Sense accés')).not.toBeOnTheScreen();
  });

  it('shows «Sense accés» to a moderator and not the children', async () => {
    mockUser = { role: 'moderator' };

    await renderGuarded();

    expect(screen.getByRole('header', { name: 'Sense accés' })).toBeOnTheScreen();
    expect(screen.queryByText("Contingut d'administrador")).not.toBeOnTheScreen();
  });

  it('shows «Sense accés» to a plain user too', async () => {
    mockUser = { role: 'user' };

    await renderGuarded();

    expect(screen.getByRole('header', { name: 'Sense accés' })).toBeOnTheScreen();
    expect(screen.queryByText("Contingut d'administrador")).not.toBeOnTheScreen();
  });

  it('draws nothing until the signed-in user is loaded', async () => {
    mockUser = undefined;

    await renderGuarded();

    expect(screen.queryByText("Contingut d'administrador")).not.toBeOnTheScreen();
    expect(screen.queryByText('Sense accés')).not.toBeOnTheScreen();
  });
});
