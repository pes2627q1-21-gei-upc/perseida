import { fireEvent, render, screen } from '@testing-library/react-native';

import PublicProfileRoute from '../../../app/(app)/users/[id]';

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockPush = jest.fn();
let mockCanGoBack = true;

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'user-42' }),
  useRouter: () => ({
    back: mockBack,
    replace: mockReplace,
    push: mockPush,
    canGoBack: () => mockCanGoBack,
  }),
}));

// The screen has its own tests: here only what the route gives it and what it does with the callbacks.
jest.mock('../../profile', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    PublicProfileScreen: ({
      userId,
      onBack,
      onOpenConversation,
    }: {
      userId: string;
      onBack: () => void;
      onOpenConversation: (id: string) => void;
    }) => (
      <>
        <Text>{`profile:${userId}`}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="back" onPress={onBack} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="open"
          onPress={() => onOpenConversation('conv-7')}
        />
      </>
    ),
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack = true;
});

describe('Route /users/[id] (TG-669)', () => {
  it('gives the screen the id of the route', async () => {
    await render(<PublicProfileRoute />);

    expect(screen.getByText('profile:user-42')).toBeOnTheScreen();
  });

  it('goes back when there is a screen to go back to', async () => {
    await render(<PublicProfileRoute />);

    await fireEvent.press(screen.getByRole('button', { name: 'back' }));

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('goes home when the profile is the first screen (a link opened directly)', async () => {
    mockCanGoBack = false;

    await render(<PublicProfileRoute />);
    await fireEvent.press(screen.getByRole('button', { name: 'back' }));

    expect(mockReplace).toHaveBeenCalledWith('/');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('opens the direct conversation the screen reports', async () => {
    await render(<PublicProfileRoute />);

    await fireEvent.press(screen.getByRole('button', { name: 'open' }));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/chat/direct/[conversationId]',
      params: { conversationId: 'conv-7' },
    });
  });
});
