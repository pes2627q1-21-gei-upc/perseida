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
});
