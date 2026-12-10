/**
 * TG-62 (PR 4b): the provider that holds the quick card of a user, and the hook that opens it
 * from any place where a user is seen. The card itself has its own tests; here is how it is
 * opened, closed and reopened for another user, through the real hook.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { type ComponentRef, useRef } from 'react';
import { Pressable, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { mockPublicUser, mockUserProfile } from '../../../../__mocks__/profile';
import { moveFocusTo } from '../../../shared/a11y/moveFocusTo';
import i18n from '../../../shared/i18n';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { profileKeys } from '../../profile/hooks/useUserProfile';
import { UserQuickCardProvider, useUserQuickCard } from './UserQuickCardProvider';

const MARTA = { id: '01a19288-a3f6-7576-a37b-8926ca81b9aa', name: 'Marta Vidal' };
const PAU = { id: '01a19288-a3f6-7576-a37b-8926ca81b9bb', name: 'Pau Soler' };

const mockPush = jest.fn();
const mockNavigate = jest.fn();
const mockPublicUserCalls: string[] = [];
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, navigate: mockNavigate }),
}));
// RNTL has no real focus: that the card gives it back is checked through the helper that moves it.
jest.mock('../../../shared/a11y/moveFocusTo', () => ({ moveFocusTo: jest.fn() }));
jest.mock('../../profile/hooks/usePublicUser', () => ({
  usePublicUser: (userId: string) => {
    mockPublicUserCalls.push(userId);
    return {
      data: { ...mockPublicUser, id: userId, followers_count: 3, following_count: 2 },
      isPending: false,
      isError: false,
      error: null,
      refetch: jest.fn(),
    };
  },
}));
jest.mock('../hooks/useFollowState', () => ({
  useFollowState: () => ({
    isFollowing: false,
    isPending: false,
    isBusy: false,
    toggle: jest.fn(),
  }),
}));
jest.mock('../haptics', () => ({ hapticSuccess: jest.fn() }));

let mockOpenCards: ReturnType<typeof useUserQuickCard>[] = [];

/** A place where a user is seen: two names that open the card, as the real ones do. */
function Names() {
  const card = useUserQuickCard();
  mockOpenCards.push(card);
  return (
    <>
      <Pressable accessibilityRole="link" onPress={() => card.openUserCard(MARTA)}>
        <Text>{MARTA.name}</Text>
      </Pressable>
      <Pressable accessibilityRole="link" onPress={() => card.openUserCard(PAU)}>
        <Text>{PAU.name}</Text>
      </Pressable>
    </>
  );
}

/** The way to open the card that a name gives its own reference with: the card gives the focus back to it. */
type OpenWithOrigin = (user: typeof MARTA, origin?: unknown) => void;
let mockOrigin: unknown;

function NameWithOrigin() {
  const { openUserCard } = useUserQuickCard();
  const ref = useRef<ComponentRef<typeof Pressable>>(null);
  return (
    <Pressable
      accessibilityRole="button"
      ref={ref}
      onPress={() => {
        mockOrigin = ref.current;
        (openUserCard as OpenWithOrigin)(MARTA, ref);
      }}
    >
      <Text>Marta amb origen</Text>
    </Pressable>
  );
}

async function renderApp(children: React.ReactNode = <Names />) {
  const client = new QueryClient();
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  client.setQueryData(profileKeys.me(), mockUserProfile);
  const tree = (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        <UserQuickCardProvider>{children}</UserQuickCardProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
  const view = await render(tree);
  return { ...view, tree };
}

const link = (name: string) => screen.getByRole('link', { name });
const card = (name: string) => screen.queryByLabelText(`Targeta de ${name}`);

beforeEach(async () => {
  jest.clearAllMocks();
  mockPublicUserCalls.length = 0;
  mockOpenCards = [];
  await i18n.changeLanguage('ca');
});

describe('UserQuickCardProvider (TG-62)', () => {
  it('renders what it wraps, with no card open', async () => {
    await renderApp();

    expect(link('Marta Vidal')).toBeOnTheScreen();
    expect(card('Marta Vidal')).toBeNull();
  });

  it('opens the card of the user that the hook is called with', async () => {
    await renderApp();

    await fireEvent.press(link('Marta Vidal'));

    expect(card('Marta Vidal')).toBeOnTheScreen();
    expect(card('Pau Soler')).toBeNull();
    expect(mockPublicUserCalls).toContain(MARTA.id);
  });

  it('closes it with «Tanca» and leaves the place it was opened from as it was', async () => {
    await renderApp();
    await fireEvent.press(link('Marta Vidal'));

    await fireEvent.press(screen.getByRole('button', { name: 'Tanca' }));

    expect(card('Marta Vidal')).toBeNull();
    expect(link('Marta Vidal')).toBeOnTheScreen();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('closes it with the back button of the system and with Escape on the web', async () => {
    await renderApp();
    await fireEvent.press(link('Marta Vidal'));

    await fireEvent(screen.getByTestId('user-quick-card-modal'), 'requestClose');

    expect(card('Marta Vidal')).toBeNull();
  });

  it('opens the card of another user afterwards, and only one card at a time', async () => {
    await renderApp();
    await fireEvent.press(link('Marta Vidal'));
    await fireEvent.press(screen.getByRole('button', { name: 'Tanca' }));

    await fireEvent.press(link('Pau Soler'));

    expect(card('Pau Soler')).toBeOnTheScreen();
    expect(card('Marta Vidal')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Tanca' })).toHaveLength(1);
  });

  it('shows the card of the last user when it is opened again without closing it', async () => {
    await renderApp();
    await fireEvent.press(link('Marta Vidal'));

    await fireEvent.press(link('Pau Soler'));

    expect(card('Pau Soler')).toBeOnTheScreen();
    expect(card('Marta Vidal')).toBeNull();
  });

  it('«Veure perfil» closes the card and goes to the profile of that user', async () => {
    await renderApp();
    await fireEvent.press(link('Pau Soler'));

    await fireEvent.press(screen.getByRole('button', { name: 'Veure perfil' }));

    expect(card('Pau Soler')).toBeNull();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/users/[id]', params: { id: PAU.id } });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('does not render again the place that reads the hook when the card opens, closes and opens again', async () => {
    await renderApp();
    expect(mockOpenCards).toHaveLength(1);

    await fireEvent.press(link('Marta Vidal'));
    await fireEvent.press(screen.getByRole('button', { name: 'Tanca' }));
    await fireEvent.press(link('Pau Soler'));

    // Opening and closing change what the provider holds, not what it gives to the screens.
    expect(mockOpenCards).toHaveLength(1);
  });

  it('keeps the same function even when the provider renders again with the same children', async () => {
    const { rerender, tree } = await renderApp();

    await rerender(tree);

    expect(new Set(mockOpenCards.map((c) => c.openUserCard)).size).toBe(1);
  });
});

describe('UserQuickCardProvider: the focus goes back to the name (TG-62, review 5)', () => {
  beforeEach(() => {
    mockOrigin = undefined;
  });

  it('gives the focus back to the name that opened it when the card is closed with «Tanca»', async () => {
    await renderApp(<NameWithOrigin />);
    await fireEvent.press(screen.getByRole('button', { name: 'Marta amb origen' }));
    expect(moveFocusTo).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Tanca' }));

    expect(mockOrigin).toBeTruthy();
    expect(moveFocusTo).toHaveBeenCalledTimes(1);
    expect(moveFocusTo).toHaveBeenCalledWith(mockOrigin);
  });

  it('gives it back too when it is closed with the back button of the system or Escape', async () => {
    await renderApp(<NameWithOrigin />);
    await fireEvent.press(screen.getByRole('button', { name: 'Marta amb origen' }));

    await fireEvent(screen.getByTestId('user-quick-card-modal'), 'requestClose');

    expect(moveFocusTo).toHaveBeenCalledWith(mockOrigin);
  });

  it('moves the focus nowhere when the card was opened without an origin', async () => {
    await renderApp();
    await fireEvent.press(link('Marta Vidal'));

    await fireEvent.press(screen.getByRole('button', { name: 'Tanca' }));

    expect(moveFocusTo).not.toHaveBeenCalled();
  });
});

describe('UserQuickCardProvider: a name outside of it (TG-62, review 7)', () => {
  it('goes to the public profile of the user instead of doing nothing', async () => {
    await render(<Names />);

    await fireEvent.press(link('Pau Soler'));

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/users/[id]', params: { id: PAU.id } });
    expect(mockPush).not.toHaveBeenCalled();
  });
});
