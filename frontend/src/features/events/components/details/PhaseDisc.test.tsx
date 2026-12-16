import { act, render, screen } from '@testing-library/react-native';
import { processColor } from 'react-native';

import { buildTheme, useTheme } from '../../../../shared/theme';
import i18n from '../../../../shared/i18n';
import { phaseDiscPath } from '../../details/phaseDisc';
import { PhaseDisc } from './PhaseDisc';

jest.mock('../../../../shared/theme', () => {
  const actual = jest.requireActual<typeof import('../../../../shared/theme')>(
    '../../../../shared/theme',
  );
  return { ...actual, useTheme: jest.fn() };
});

const mockUseTheme = jest.mocked(useTheme);
const HIDDEN = { includeHiddenElements: true };
const RADIUS = 46;

function colorPayload(color: unknown): unknown {
  return typeof color === 'object' && color !== null && 'payload' in color ? color.payload : color;
}

function luminance(hex: string) {
  const channels = hex
    .slice(1)
    .match(/.{2}/g)!
    .map((channel) => Number.parseInt(channel, 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));

  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrastRatio(first: string, second: string) {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

beforeEach(() => {
  mockUseTheme.mockReset();
  mockUseTheme.mockReturnValue(buildTheme('dia'));
});

afterEach(async () => {
  jest.restoreAllMocks();
  await act(() => i18n.changeLanguage('ca'));
});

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

  it.each(['dia', 'posta', 'nit', 'vermell'] as const)(
    'TG-55: uses theme tokens with at least 3:1 lit/shadow contrast in %s',
    async (themeName) => {
      const theme = buildTheme(themeName);
      mockUseTheme.mockReturnValue(theme);

      await render(<PhaseDisc illuminationPct={25} waxing />);

      const shadow = screen.getByTestId('phase-limb', HIDDEN);
      const lit = screen.getByTestId('phase-lit', HIDDEN);
      const expectedShadow =
        themeName === 'dia' ? theme.colors.text.primary : theme.colors.surface.glassSolid;

      expect(colorPayload(shadow.props.fill)).toBe(processColor(expectedShadow));
      expect(shadow.props.fillOpacity).toBeUndefined();
      expect(colorPayload(lit.props.fill)).toBe(processColor(theme.colors.lake.glow));
      expect(contrastRatio(theme.colors.lake.glow, expectedShadow)).toBeGreaterThanOrEqual(3);
    },
  );

  it.each(['dia', 'posta', 'nit', 'vermell'] as const)(
    'TG-55: exposes waxing and waning labels in %s',
    async (themeName) => {
      mockUseTheme.mockReturnValue(buildTheme(themeName));

      const { rerender } = await render(<PhaseDisc illuminationPct={25} waxing />);

      expect(screen.getByRole('image', { name: 'Lluna creixent' })).toBeOnTheScreen();
      await rerender(<PhaseDisc illuminationPct={25} waxing={false} />);
      expect(screen.getByRole('image', { name: 'Lluna minvant' })).toBeOnTheScreen();
    },
  );

  it('TG-55: announces waxing and waning with localized image labels', async () => {
    const labels = [
      ['ca', true, 'Lluna creixent'],
      ['ca', false, 'Lluna minvant'],
      ['es', true, 'Luna creciente'],
      ['es', false, 'Luna menguante'],
      ['en', true, 'Waxing Moon'],
      ['en', false, 'Waning Moon'],
    ] as const;

    for (const [language, waxing, label] of labels) {
      await act(() => i18n.changeLanguage(language));
      await render(<PhaseDisc illuminationPct={25} waxing={waxing} />);

      expect(screen.getByRole('image', { name: label })).toBeOnTheScreen();
    }
  });

  it('is an image with its explicit label when provided', async () => {
    await render(
      <PhaseDisc illuminationPct={25} waxing accessibilityLabel="Lluna creixent, 25 %" />,
    );

    expect(screen.getByRole('image', { name: 'Lluna creixent, 25 %' })).toBeOnTheScreen();
  });

  it('is hidden from the screen reader when phase direction is unknown', async () => {
    await render(<PhaseDisc illuminationPct={25} waxing={null} />);

    expect(screen.queryByRole('image')).toBeNull();
    expect(screen.getByTestId('phase-disc', HIDDEN)).toBeTruthy();
  });
});
