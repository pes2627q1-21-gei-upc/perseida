/**
 * TG-62 (PR 4b): the provider that holds the quick card of a user, and the hook that opens it
 * from any place where a user is seen. The card itself has its own tests; here is how it is
 * opened, closed and reopened for another user, through the real hook.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { mockPublicUser, mockUserProfile } from '../../../../__mocks__/profile';
import i18n from '../../../shared/i18n';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { profileKeys } from '../../profile/hooks/useUserProfile';
import { UserQuickCardProvider, useUserQuickCard } from './UserQuickCardProvider';

const MARTA = { id: '01a19288-a3f6-7576-a37b-8926ca81b9aa', name: 'Marta Vidal' };
const PAU = { id: '01a19288-a3f6-7576-a37b-8926ca81b9bb', name: 'Pau Soler' };

const mockPush = jest.fn();
const mockPublicUserCalls: string[] = [];
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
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

async function renderApp() {
  const client = new QueryClient();
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  client.setQueryData(profileKeys.me(), mockUserProfile);
  const tree = (
    <QueryClientProvider client={client}>
      <UserQuickCardProvider>
        <Names />
      </UserQuickCardProvider>
    </QueryClientProvider>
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
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/users/[id]', params: { id: PAU.id } });
  });

  it('gives the same function on every render, so a screen that reads it does not render again', async () => {
    const { rerender, tree } = await renderApp();
    await fireEvent.press(link('Marta Vidal'));

    await rerender(tree);

    const functions = mockOpenCards.map((c) => c.openUserCard);
    expect(functions.length).toBeGreaterThan(1);
    expect(new Set(functions).size).toBe(1);
  });
});
