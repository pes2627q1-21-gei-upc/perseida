import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import * as ReactNative from 'react-native';

import i18n from '../../../shared/i18n';
import { setThemeMode, useThemeMode } from '../../../shared/theme';
import { ThemeModeCard } from '../components/ThemeModeCard';

// Each icon becomes a tagged view, so the test can tell which one each option draws.
jest.mock('phosphor-react-native', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const icon = (name: string) => {
    function Icon() {
      return <View testID={`icon-${name}`} />;
    }
    return Icon;
  };
  return {
    ...jest.requireActual<object>('phosphor-react-native'),
    Desktop: icon('desktop'),
    Moon: icon('moon'),
    Sun: icon('sun'),
  };
});

jest.mock('../../../shared/theme/themeStorage', () => ({
  getSavedThemeMode: jest.fn(async () => null),
  saveThemeMode: jest.fn(async () => undefined),
}));

function Probe() {
  return <ReactNative.Text testID="mode">{useThemeMode()}</ReactNative.Text>;
}

beforeEach(async () => {
  await i18n.changeLanguage('ca');
  jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
});

afterEach(async () => {
  await act(async () => setThemeMode('system'));
  jest.restoreAllMocks();
});

describe('ThemeModeCard (TG-947)', () => {
  it('is a radio group named «Tema» with Clar, Fosc and Sistema', async () => {
    await render(<ThemeModeCard />);

    expect(screen.getByText('Tema')).toBeOnTheScreen();
    expect(screen.getByLabelText('Tema').props.accessibilityRole).toBe('radiogroup');
    expect(screen.getByRole('radio', { name: 'Clar' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Fosc' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Sistema' })).toBeOnTheScreen();
  });

  it('starts on «Sistema» and tells the selected option by state, not only by colour', async () => {
    await render(<ThemeModeCard />);

    expect(screen.getByRole('radio', { name: 'Sistema' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Fosc' })).not.toBeChecked();
  });

  it('changes the app theme when an option is chosen', async () => {
    await render(
      <>
        <ThemeModeCard />
        <Probe />
      </>,
    );

    await fireEvent.press(screen.getByRole('radio', { name: 'Fosc' }));

    expect(screen.getByRole('radio', { name: 'Fosc' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Sistema' })).not.toBeChecked();
    expect(screen.getByTestId('mode')).toHaveTextContent('dark');
  });

  it('draws a sun for «Clar», a moon for «Fosc» and a screen for «Sistema»', async () => {
    await render(<ThemeModeCard />);

    expect(
      within(screen.getByRole('radio', { name: 'Clar' })).getByTestId('icon-sun'),
    ).toBeTruthy();
    expect(
      within(screen.getByRole('radio', { name: 'Fosc' })).getByTestId('icon-moon'),
    ).toBeTruthy();
    expect(
      within(screen.getByRole('radio', { name: 'Sistema' })).getByTestId('icon-desktop'),
    ).toBeTruthy();
  });

  it('has touch targets of at least 44 points', async () => {
    await render(<ThemeModeCard />);

    expect(screen.getByRole('radio', { name: 'Clar' })).toHaveStyle({ minHeight: 48 });
  });

  it.each([
    ['es', 'Tema', 'Claro', 'Oscuro', 'Sistema'],
    ['en', 'Theme', 'Light', 'Dark', 'System'],
  ])('is translated to %s', async (lng, title, light, dark, system) => {
    await i18n.changeLanguage(lng);
    await render(<ThemeModeCard />);

    expect(screen.getByText(title)).toBeOnTheScreen();
    expect(screen.getByLabelText(title).props.accessibilityRole).toBe('radiogroup');
    for (const name of [light, dark, system]) {
      expect(screen.getByRole('radio', { name })).toBeOnTheScreen();
    }
  });
});
