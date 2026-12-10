import { fireEvent, render, screen } from '@testing-library/react-native';

import FollowsRoute from '../../../app/(app)/follows/[id]';

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockSetParams = jest.fn();
let mockCanGoBack = true;
let mockParams: { id: string; tab?: string | string[] } = { id: 'user-42', tab: 'following' };

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({
    back: mockBack,
    replace: mockReplace,
    setParams: mockSetParams,
    canGoBack: () => mockCanGoBack,
  }),
}));

// The screen has its own tests: here only what the route gives it and what it does with onBack.
jest.mock('../../follows/components/FollowListScreen', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    FollowListScreen: ({
      userId,
      initialTab,
      onBack,
      onTabChange,
    }: {
      userId: string;
      initialTab: string;
      onBack: () => void;
      onTabChange?: (tab: string) => void;
    }) => (
      <>
        <Text>{`list:${userId}:${initialTab}`}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="back" onPress={onBack} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="choose following"
          onPress={() => onTabChange?.('following')}
        />
      </>
    ),
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack = true;
  mockParams = { id: 'user-42', tab: 'following' };
});

describe('Route /follows/[id] (TG-62)', () => {
  it('gives the screen the id and the tab of the route', async () => {
    await render(<FollowsRoute />);

    expect(screen.getByText('list:user-42:following')).toBeOnTheScreen();
  });

  it('opens the followers when the tab is «followers»', async () => {
    mockParams = { id: 'user-42', tab: 'followers' };

    await render(<FollowsRoute />);

    expect(screen.getByText('list:user-42:followers')).toBeOnTheScreen();
  });

  it.each([
    ['without a tab', undefined],
    ['with a tab that does not exist', 'blocked'],
    ['with the tab repeated', ['following', 'followers']],
  ])('opens the followers %s', async (_case, tab) => {
    mockParams = { id: 'user-42', tab };

    await render(<FollowsRoute />);

    expect(screen.getByText('list:user-42:followers')).toBeOnTheScreen();
  });

  it('goes back when there is a screen to go back to', async () => {
    await render(<FollowsRoute />);

    await fireEvent.press(screen.getByRole('button', { name: 'back' }));

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('goes home when the list is the first screen (a link opened directly)', async () => {
    mockCanGoBack = false;

    await render(<FollowsRoute />);
    await fireEvent.press(screen.getByRole('button', { name: 'back' }));

    expect(mockReplace).toHaveBeenCalledWith('/');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('writes the tab the person chooses in the address, so it reflects what is on the screen (TG-62 fix 12)', async () => {
    mockParams = { id: 'user-42', tab: 'followers' };
    await render(<FollowsRoute />);

    await fireEvent.press(screen.getByRole('button', { name: 'choose following' }));

    expect(mockSetParams).toHaveBeenCalledTimes(1);
    expect(mockSetParams).toHaveBeenCalledWith({ tab: 'following' });
  });

  it('does not touch the address while nothing is chosen', async () => {
    await render(<FollowsRoute />);

    expect(mockSetParams).not.toHaveBeenCalled();
  });
});
