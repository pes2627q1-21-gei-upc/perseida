import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import GamificationRoute from '../../../app/(app)/gamification';
import LockedAchievementsRoute from '../../../app/(app)/locked-achievements';

// TG-861: the routes only render the screens of the feature, which have their own tests.
jest.mock('../../achievements/components/AchievementsScreen', () => {
  const { Text: MockText } = jest.requireActual<typeof import('react-native')>('react-native');
  return { AchievementsScreen: () => <MockText>achievements-screen</MockText> };
});
jest.mock('../../achievements/components/LockedAchievementsScreen', () => {
  const { Text: MockText } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    LockedAchievementsScreen: ({ onBack }: { onBack: () => void }) => (
      <MockText accessibilityRole="button" onPress={onBack}>
        back
      </MockText>
    ),
  };
});

const routes = {
  '(app)/gamification': GamificationRoute,
  '(app)/locked-achievements': LockedAchievementsRoute,
  '(app)/profile': () => <Text>profile-screen</Text>,
};

describe('Routes of the achievements (TG-861)', () => {
  it('TG-861 /gamification renders the «Fites» screen', async () => {
    await renderRouter(routes, { initialUrl: '/gamification' });

    expect(screen.getByText('achievements-screen')).toBeOnTheScreen();
  });

  it('TG-861 back returns to the previous screen when there is one', async () => {
    const app = await renderRouter(routes, { initialUrl: '/profile' });
    await act(async () => {
      router.push('/locked-achievements');
    });

    await fireEvent.press(screen.getByRole('button', { name: 'back' }));

    expect(app.getPathname()).toBe('/profile');
  });

  it('TG-861 back goes to «Fites» when the view was opened directly', async () => {
    const app = await renderRouter(routes, { initialUrl: '/locked-achievements' });

    await fireEvent.press(screen.getByRole('button', { name: 'back' }));

    expect(app.getPathname()).toBe('/gamification');
  });
});
