import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { colors } from '../../../../shared/theme';
import { ExplanationCard } from './ExplanationCard';

describe('ExplanationCard', () => {
  it('has the title as a heading and the body as plain text', async () => {
    await render(<ExplanationCard title="Per què passa" body="La Lluna s'amaga a l'ombra." />);

    expect(screen.getByRole('header', { name: 'Per què passa' })).toBeOnTheScreen();
    expect(screen.getByText("La Lluna s'amaga a l'ombra.")).toBeOnTheScreen();
  });

  it('is a card of flat glass, as the rest of the page', async () => {
    await render(<ExplanationCard title="t" body="b" />);

    expect(screen.getByTestId('flat-glass')).toBeOnTheScreen();
  });

  it('sits on the opaque glass: long reading text must not show the scene through it', async () => {
    await render(<ExplanationCard title="t" body="b" />);

    expect(StyleSheet.flatten(screen.getByTestId('flat-glass').props.style).backgroundColor).toBe(
      colors.dia.surface.glassSolid,
    );
  });
});
