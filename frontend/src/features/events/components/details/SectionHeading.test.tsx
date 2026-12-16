import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { colors } from '../../../../shared/theme';
import { SectionHeading } from './SectionHeading';

let mockReduceTransparency = false;
jest.mock('../../../../shared/ui/useReduceTransparency', () => ({
  useReduceTransparency: () => mockReduceTransparency,
}));

afterEach(() => {
  mockReduceTransparency = false;
});

const pill = () => StyleSheet.flatten(screen.getByRole('header').parent?.props.style);

describe('SectionHeading', () => {
  it('is a heading on a pill of glass', async () => {
    await render(<SectionHeading title="Dades tècniques" />);

    expect(screen.getByRole('header', { name: 'Dades tècniques' })).toBeOnTheScreen();
    expect(pill().backgroundColor).toBe(colors.dia.surface.glass);
  });

  it('turns opaque with "Reduce transparency"', async () => {
    mockReduceTransparency = true;

    await render(<SectionHeading title="Dades tècniques" />);

    expect(pill().backgroundColor).toBe(colors.dia.surface.glassSolid);
  });
});
