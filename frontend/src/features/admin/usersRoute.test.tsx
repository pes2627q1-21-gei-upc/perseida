import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

let mockUser: { role: 'user' | 'moderator' | 'admin' } | undefined;
jest.mock('../auth/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ data: mockUser }),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: jest.fn() }) }));
// The screen has its own tests: here a stand-in shows when the route draws it.
jest.mock(
  './users/components/UsersScreen',
  () => {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return {
      UsersScreen: ({ renderActions }: { renderActions?: (user: unknown) => ReactNode }) => (
        <>
          <Text>{"Pantalla d'usuaris"}</Text>
          {renderActions?.({
            id: 'u-1',
            email: 'pol@example.test',
            display_name: 'Pol Vidal',
            avatar_url: null,
            role: 'user',
            status: 'active',
            created_at: '2026-01-01T10:00:00Z',
            last_login_at: null,
            suspension: null,
          })}
        </>
      ),
    };
  },
  { virtual: true },
);

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

async function renderRoute() {
  // Imported inside the test so a missing route fails that test (red).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const UsersRoute = require('../../app/(admin)/panel/users').default;
  await act(async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <UsersRoute />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );
  });
}

afterEach(() => {
  mockUser = undefined;
});

describe('route /panel/users (TG-78 TG-691)', () => {
  it('shows the users screen to an admin', async () => {
    mockUser = { role: 'admin' };

    await renderRoute();

    expect(screen.getByText("Pantalla d'usuaris")).toBeOnTheScreen();
  });

  it('connects the actions of each account (TG-78 criteri 13): «Suspèn» in the row', async () => {
    mockUser = { role: 'admin' };

    await renderRoute();

    expect(screen.getByRole('button', { name: 'Suspèn Pol Vidal' })).toBeOnTheScreen();
  });

  it('shows «Sense accés» to a moderator who goes to the address by hand', async () => {
    mockUser = { role: 'moderator' };

    await renderRoute();

    expect(screen.getByText('Sense accés')).toBeOnTheScreen();
    expect(screen.queryByText("Pantalla d'usuaris")).not.toBeOnTheScreen();
  });
});
