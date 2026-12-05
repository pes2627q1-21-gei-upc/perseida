import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { colors, radii } from '../../../../shared/theme';
import { FlatGlass } from './FlatGlass';

let mockReduceTransparency = false;
jest.mock('../../../../shared/ui/useReduceTransparency', () => ({
  useReduceTransparency: () => mockReduceTransparency,
}));

afterEach(() => {
  mockReduceTransparency = false;
});

describe('FlatGlass', () => {
  it('is a flat translucent glass card: the alpha of the glass and a border', async () => {
    await render(
      <FlatGlass>
        <Text>inside</Text>
      </FlatGlass>,
    );

    const style = StyleSheet.flatten(screen.getByTestId('flat-glass').props.style);
    expect(screen.getByText('inside')).toBeOnTheScreen();
    expect(style.backgroundColor).toBe(colors.dia.surface.glass);
    expect(style.borderColor).toBe(colors.dia.surface.glassBorder);
    expect(style.borderRadius).toBe(radii.lg);
  });

  it('turns opaque with "Reduce transparency"', async () => {
    mockReduceTransparency = true;

    await render(<FlatGlass>{null}</FlatGlass>);

    expect(StyleSheet.flatten(screen.getByTestId('flat-glass').props.style).backgroundColor).toBe(
      colors.dia.surface.glassSolid,
    );
  });

  it('with solid it uses the opaque glass even without "Reduce transparency"', async () => {
    await render(<FlatGlass solid>{null}</FlatGlass>);

    const flat = screen.getByTestId('flat-glass');
    expect(StyleSheet.flatten(flat.props.style).backgroundColor).toBe(
      colors.dia.surface.glassSolid,
    );
    expect(StyleSheet.flatten(flat.props.style).borderColor).toBe(colors.dia.surface.glassBorder);
  });
});
