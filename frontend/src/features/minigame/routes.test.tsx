import { fireEvent, render, screen } from '@testing-library/react-native';

import MinigameRoute from '../../app/(app)/minigame/[challengeId]';

// Review of PR #285: the route lives in the tabs and is not unmounted when left, so
// a second challenge, or the same one opened again, must start from scratch.
const mockParams: { challengeId?: string; name?: string } = { challengeId: 'challenge-A' };
const mockIsFocused = { value: true };
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => mockIsFocused.value,
  useRouter: () => ({ canGoBack: () => true, back: jest.fn(), replace: jest.fn() }),
}));

jest.mock('./components/MinigameScreen', () => {
  const React = jest.requireActual('react');
  const { Pressable, Text, View } = jest.requireActual('react-native');

  return {
    MinigameScreen: ({ challengeId }: { challengeId: string }) => {
      const [played, setPlayed] = React.useState('not played');
      return (
        <View>
          <Text testID="challenge-id">{challengeId}</Text>
          <Text>{played}</Text>
          <Pressable accessibilityRole="button" onPress={() => setPlayed('played')}>
            <Text>Play</Text>
          </Pressable>
        </View>
      );
    },
  };
});

beforeEach(() => {
  mockParams.challengeId = 'challenge-A';
  mockIsFocused.value = true;
});

describe('MinigameRoute (TG-97)', () => {
  it('starts a second challenge from scratch', async () => {
    const route = await render(<MinigameRoute />);
    await fireEvent.press(screen.getByRole('button', { name: 'Play' }));
    expect(screen.getByText('played')).toBeOnTheScreen();

    mockParams.challengeId = 'challenge-B';
    await route.rerender(<MinigameRoute />);

    expect(screen.getByTestId('challenge-id').props.children).toBe('challenge-B');
    expect(screen.getByText('not played')).toBeOnTheScreen();
  });

  it('reads the same challenge again when it is opened again', async () => {
    const route = await render(<MinigameRoute />);
    await fireEvent.press(screen.getByRole('button', { name: 'Play' }));

    mockIsFocused.value = false;
    await route.rerender(<MinigameRoute />);
    expect(screen.getByText('played')).toBeOnTheScreen();

    mockIsFocused.value = true;
    await route.rerender(<MinigameRoute />);

    expect(screen.getByText('not played')).toBeOnTheScreen();
  });

  it('keeps the challenge while it is on screen', async () => {
    const route = await render(<MinigameRoute />);
    await fireEvent.press(screen.getByRole('button', { name: 'Play' }));

    await route.rerender(<MinigameRoute />);

    expect(screen.getByText('played')).toBeOnTheScreen();
  });
});
