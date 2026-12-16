import { render, screen } from '@testing-library/react-native';

import { cityPark, darkValley, hillTop } from '../../../../__mocks__/zones';
import i18n from '../../../shared/i18n';
import { formatDistance } from '../../meeting-points/formatMeetingPoint';
import { ZoneRow } from './ZoneRow';

// Every icon as a plain view that says what it is, keeping the props it is given (so a prop
// that hides it from screen readers still hides it).
jest.mock('phosphor-react-native', () => {
  const { createElement } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const actual = jest.requireActual('phosphor-react-native');
  return new Proxy(actual, {
    get(target, name) {
      if (typeof name === 'string' && /^[A-Z]/.test(name)) {
        return (props: Record<string, unknown>) =>
          createElement(View, { ...props, testID: `icon-${name}` });
      }
      return target[name];
    },
  });
});

const t = (key: string, options?: Record<string, unknown>) => i18n.t(key, options);

function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A percentage written as «23%» or «23 %» (the space depends on the language). */
function percent(value: number) {
  return new RegExp(`${value}\\s?%`);
}

/** The name read by screen readers for the row of the zone. */
function readName(name: string): string {
  return String(screen.getByLabelText(new RegExp(`^${escape(name)}`)).props.accessibilityLabel);
}

describe('ZoneRow (TG-72)', () => {
  it('is one accessible element, named after the zone first', async () => {
    await render(<ZoneRow zone={darkValley} />);

    const row = screen.getByLabelText(new RegExp(`^${escape(darkValley.name)}`));
    expect(row).toHaveProp('accessible', true);
    // Only a reading: it cannot be pressed.
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('shows the name and the formatted distance', async () => {
    await render(<ZoneRow zone={darkValley} />);

    expect(screen.getByText(darkValley.name)).toBeTruthy();
    expect(screen.getByText(formatDistance(darkValley.distance_km * 1000, 'ca'))).toBeTruthy();
  });

  it('formats the distance in the language of the app', async () => {
    await i18n.changeLanguage('en');
    try {
      await render(<ZoneRow zone={hillTop} />);

      expect(screen.getByText(formatDistance(hillTop.distance_km * 1000, 'en'))).toBeTruthy();
    } finally {
      await i18n.changeLanguage('ca');
    }
  });

  it('reads the distance, the score, the clouds and the light pollution in its name', async () => {
    await render(<ZoneRow zone={darkValley} />);

    const label = readName(darkValley.name);
    expect(label).toContain(formatDistance(darkValley.distance_km * 1000, 'ca'));
    expect(label).toContain(String(darkValley.recommendation_score));
    expect(label).toMatch(percent(darkValley.cloud_coverage));
    expect(label).toContain(t('zones.lightPollution.low'));
  });

  it('shows the score and the clouds as text on screen', async () => {
    await render(<ZoneRow zone={darkValley} />);

    const shown = screen
      .queryAllByText(/[\s\S]*/)
      .map((text) => [text.props.children].flat().join(''))
      .join(' | ');
    expect(shown).toContain(String(darkValley.recommendation_score));
    expect(shown).toMatch(percent(darkValley.cloud_coverage));
  });

  // TG-969: the score weighs the sky of the zone, not whether the event can be seen from it.
  it('leaves the score out, on screen and in its name, when asked to', async () => {
    await render(<ZoneRow zone={darkValley} showScore={false} />);

    const score = t('zones.row.score', { score: darkValley.recommendation_score });
    expect(screen.queryByText(score)).toBeNull();
    expect(readName(darkValley.name)).not.toContain(score);
    // The rest of the reading stays.
    expect(screen.getByText(darkValley.name)).toBeTruthy();
    expect(readName(darkValley.name)).toMatch(percent(darkValley.cloud_coverage));
  });

  it.each([
    ['low', darkValley],
    ['medium', hillTop],
    ['high', cityPark],
  ] as const)(
    'says the %s light pollution in words, not only with a colour',
    async (level, zone) => {
      await render(<ZoneRow zone={zone} />);

      const word = t(`zones.lightPollution.${level}`);
      expect(word).not.toBe(`zones.lightPollution.${level}`);
      expect(screen.getByText(word)).toBeTruthy();
      expect(readName(zone.name)).toContain(word);
      for (const other of ['low', 'medium', 'high'].filter((each) => each !== level)) {
        expect(screen.queryByText(t(`zones.lightPollution.${other}`))).toBeNull();
        expect(readName(zone.name)).not.toContain(t(`zones.lightPollution.${other}`));
      }
    },
  );

  it('has a different word for each level of light pollution', () => {
    const words = ['low', 'medium', 'high'].map((level) => t(`zones.lightPollution.${level}`));

    expect(new Set(words).size).toBe(3);
  });

  it('hides every icon from screen readers', async () => {
    await render(<ZoneRow zone={darkValley} />);

    expect(
      screen.queryAllByTestId(/^icon-/, { includeHiddenElements: true }).length,
    ).toBeGreaterThan(0);
    expect(screen.queryAllByTestId(/^icon-/)).toEqual([]);
  });

  it('TG-938: draws its three icons in regular weight, not duotone', async () => {
    await render(<ZoneRow zone={darkValley} />);

    for (const name of ['MapPin', 'Star', 'Cloud']) {
      const icon = screen.getByTestId(`icon-${name}`, { includeHiddenElements: true });
      expect((icon.props as { weight?: string }).weight ?? 'regular').toBe('regular');
    }
  });
});
