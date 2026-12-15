import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import '../../../shared/i18n';
import { readingMaxWidth } from '../../../shared/theme';
import { AchievementsScreen } from './AchievementsScreen';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

// Each section loads its own data and has its own tests: here they are stand-ins.
jest.mock('./AchievementProgressSection', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { AchievementProgressSection: () => <Text>achievement-progress-section</Text> };
});
jest.mock('./AchievementsSection', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { AchievementsSection: () => <Text>achievements-section</Text> };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

async function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <AchievementsScreen />
    </SafeAreaProvider>,
  );
}

afterEach(() => mockPush.mockClear());

describe('AchievementsScreen (TG-861)', () => {
  it('is titled «Fites» and shows the next achievements and the badges, not «coming soon»', async () => {
    await renderScreen();

    expect(screen.getByRole('header', { name: 'Fites' })).toBeOnTheScreen();
    expect(screen.getByText('achievement-progress-section')).toBeOnTheScreen();
    expect(screen.getByText('achievements-section')).toBeOnTheScreen();
    expect(screen.queryByText('Pròximament')).not.toBeOnTheScreen();
  });

  it('gives access to the question of the day', async () => {
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Pregunta del dia' }));

    expect(mockPush).toHaveBeenCalledWith('/quiz');
  });

  it('exposes the question of the day by id, so the E2E flow does not depend on the language', async () => {
    await renderScreen();

    await fireEvent.press(screen.getByTestId('achievements-quiz'));

    expect(mockPush).toHaveBeenCalledWith('/quiz');
  });

  it('lets the content use the responsive reading width while keeping side gutters', async () => {
    await renderScreen();

    expect(screen.getByRole('header', { name: 'Fites' }).parent!).toHaveStyle({
      width: '100%',
      maxWidth: readingMaxWidth,
    });
  });
});
