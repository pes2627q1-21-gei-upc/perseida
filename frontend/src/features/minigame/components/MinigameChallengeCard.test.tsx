import { fireEvent, render, screen } from '@testing-library/react-native';

import i18n from '../../../shared/i18n';
import { MinigameChallengeCard } from './MinigameChallengeCard';

beforeEach(async () => {
  await i18n.changeLanguage('ca');
});

describe('MinigameChallengeCard (TG-97)', () => {
  it('tells the challenger who they challenged and opens the challenge', async () => {
    const onOpen = jest.fn();
    await render(<MinigameChallengeCard kind="challenge" mine name="Laia" onOpen={onOpen} />);

    expect(screen.getByText("Has reptat Laia al minijoc d'astronomia.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Obre el repte/ }));

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('tells the opponent who challenged them', async () => {
    await render(
      <MinigameChallengeCard kind="challenge" mine={false} name="Laia" onOpen={jest.fn()} />,
    );

    expect(screen.getByText("Laia t'ha reptat al minijoc d'astronomia.")).toBeTruthy();
  });

  it('offers the result once both have played, with the text in the button name', async () => {
    await render(
      <MinigameChallengeCard kind="result" mine={false} name="Laia" onOpen={jest.fn()} />,
    );

    expect(screen.getByText('Ja hi ha resultat del repte amb Laia.')).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: 'Mira el resultat. Ja hi ha resultat del repte amb Laia.',
      }),
    ).toBeTruthy();
  });

  it('shows who won and the scores once both have played (criterion 3)', async () => {
    const result = { outcome: 'won', myScore: 7, otherScore: 4, otherUntimed: false } as const;
    await render(
      <MinigameChallengeCard
        kind="result"
        mine={false}
        name="Laia"
        result={result}
        total={10}
        onOpen={jest.fn()}
      />,
    );

    expect(screen.getByText('Has guanyat!')).toBeTruthy();
    expect(screen.getByText('Tu 7 de 10 · Laia 4 de 10')).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: 'Mira el resultat. Has guanyat! Tu 7 de 10 · Laia 4 de 10',
      }),
    ).toBeTruthy();
  });

  it('names the winner when the other got more right', async () => {
    const result = { outcome: 'lost', myScore: 2, otherScore: 8, otherUntimed: false } as const;
    await render(
      <MinigameChallengeCard
        kind="result"
        mine
        name="Laia"
        result={result}
        total={10}
        onOpen={jest.fn()}
      />,
    );

    expect(screen.getByText('Ha guanyat Laia')).toBeTruthy();
    expect(screen.getByText('Tu 2 de 10 · Laia 8 de 10')).toBeTruthy();
  });
});
