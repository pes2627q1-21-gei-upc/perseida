import { fireEvent, render, screen } from '@testing-library/react-native';
import { BottomTabBarHeightContext } from 'expo-router/tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import GamificationScreen from '../../app/(app)/gamification';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

beforeEach(() => {
  mockPush.mockReset();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('GamificationScreen (TG-860)', () => {
  it('offers an accessible shortcut to the daily quiz (/quiz)', async () => {
    await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <BottomTabBarHeightContext.Provider value={64}>
          <GamificationScreen />
        </BottomTabBarHeightContext.Provider>
      </SafeAreaProvider>,
    );

    const quizButton = screen.getByRole('button', { name: 'Pregunta del dia' });
    await fireEvent.press(quizButton);

    expect(mockPush).toHaveBeenCalledWith('/quiz');
  });
});
