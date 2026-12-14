import { fireEvent, render, screen } from '@testing-library/react-native';

import { achievement } from '../../../../__mocks__/achievements';
import i18n from '../../../shared/i18n';
import { colors, focusRingShadow } from '../../../shared/theme';
import { AchievementTrophy } from './AchievementTrophy';

const unlocked = achievement({
  code: 'primera_llum',
  current: 1,
  goal: 1,
  unlocked: true,
  unlocked_at: '2026-11-10T08:00:00Z',
});
const pending = achievement({ code: 'lluna_plena', name: 'Lluna plena', current: 3, goal: 14 });
const description = i18n.t('achievements.descriptions.lluna_plena');

describe('AchievementTrophy (TG-59 #578)', () => {
  it('criterion 3: an unlocked achievement shows its name and is a button', async () => {
    await render(<AchievementTrophy achievement={unlocked} onPress={jest.fn()} />);

    expect(screen.getByText('Primera llum')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Primera llum' })).toBeOnTheScreen();
  });

  it('announces that pressing it opens the description', async () => {
    await render(<AchievementTrophy achievement={unlocked} onPress={jest.fn()} />);

    expect(screen.getByRole('button')).toHaveProp('accessibilityHint', 'Obre la descripció');
  });

  it('pressing an unlocked achievement gives it to onPress', async () => {
    const onPress = jest.fn();
    await render(<AchievementTrophy achievement={unlocked} onPress={onPress} />);

    await fireEvent.press(screen.getByRole('button'));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledWith(unlocked);
  });

  it('TG-861: a locked achievement shows its name, what to do and the progress', async () => {
    await render(<AchievementTrophy achievement={pending} onPress={jest.fn()} />);

    expect(screen.getByText('Lluna plena')).toBeOnTheScreen();
    expect(screen.getByText(description)).toBeOnTheScreen();
    expect(screen.getByText('3/14 dies')).toBeOnTheScreen();
  });

  it('TG-861: the progress outside the streaks is a plain count', async () => {
    const quiz = achievement({ code: 'astronom_aprenent', category: 'quiz', current: 0, goal: 10 });

    await render(<AchievementTrophy achievement={quiz} onPress={jest.fn()} />);

    expect(screen.getByText('0/10')).toBeOnTheScreen();
  });

  it('TG-861: the progress never goes over the goal or under zero', async () => {
    const over = achievement({ category: 'quiz', current: 12, goal: 10 });
    const under = achievement({ code: 'lluna_plena', category: 'quiz', current: -1, goal: 14 });

    await render(
      <>
        <AchievementTrophy achievement={over} onPress={jest.fn()} />
        <AchievementTrophy achievement={under} onPress={jest.fn()} />
      </>,
    );

    expect(screen.getByText('10/10')).toBeOnTheScreen();
    expect(screen.getByText('0/14')).toBeOnTheScreen();
  });

  it('TG-861: the screen reader says it is locked, what to do and the progress', async () => {
    await render(<AchievementTrophy achievement={pending} onPress={jest.fn()} />);

    expect(
      screen.getByLabelText(`Insígnia bloquejada: Lluna plena. ${description} 3 de 14`),
    ).toBeOnTheScreen();
  });

  it('criterion 5: a pending achievement cannot be pressed, so it cannot be shared', async () => {
    await render(<AchievementTrophy achievement={pending} onPress={jest.fn()} />);

    // Nothing to press: no button for the screen reader and none for the touch.
    expect(screen.queryByRole('button')).not.toBeOnTheScreen();
  });

  it('criterion 8: with the keyboard the trophy shows the focus ring, and loses it on leaving', async () => {
    await render(<AchievementTrophy achievement={unlocked} onPress={jest.fn()} />);
    const circle = screen.getByTestId('achievement-trophy-circle');
    const ring = focusRingShadow(colors.dia.focusRing);

    expect(circle).not.toHaveStyle({ boxShadow: ring });
    await fireEvent(screen.getByRole('button'), 'focus');
    expect(circle).toHaveStyle({ boxShadow: ring });
    await fireEvent(screen.getByRole('button'), 'blur');
    expect(circle).not.toHaveStyle({ boxShadow: ring });
  });

  it('criterion 8: a long name is not cut when the text of the system is large', async () => {
    await render(<AchievementTrophy achievement={unlocked} onPress={jest.fn()} />);

    expect(screen.getByText('Primera llum')).not.toHaveProp('numberOfLines');
  });
});
