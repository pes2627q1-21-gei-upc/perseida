import { render, screen } from '@testing-library/react-native';

import { phaseDiscPath } from '../../details/phaseDisc';
import { PhaseDisc } from './PhaseDisc';

const HIDDEN = { includeHiddenElements: true };
const RADIUS = 46;

describe('PhaseDisc', () => {
  it('draws the lit part', async () => {
    await render(<PhaseDisc illuminationPct={25} waxing />);

    expect(screen.getByTestId('phase-lit', HIDDEN).props.d).toBe(phaseDiscPath(25, true, RADIUS));
  });

  it('draws only the dark limb when nothing is lit', async () => {
    await render(<PhaseDisc illuminationPct={0} waxing />);

    expect(screen.queryByTestId('phase-lit', HIDDEN)).toBeNull();
    expect(screen.getByTestId('phase-limb', HIDDEN)).toBeTruthy();
  });

  it('is an image with its label when it has one', async () => {
    await render(
      <PhaseDisc illuminationPct={25} waxing accessibilityLabel="Lluna creixent, 25 %" />,
    );

    expect(screen.getByRole('image', { name: 'Lluna creixent, 25 %' })).toBeOnTheScreen();
  });

  it('is hidden from the screen reader without a label, as the number beside it says it all', async () => {
    await render(<PhaseDisc illuminationPct={25} waxing />);

    expect(screen.queryByRole('image')).toBeNull();
    expect(screen.getByTestId('phase-disc', HIDDEN)).toBeTruthy();
  });
});
