import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import * as ReactNative from 'react-native';

import i18n from '../../../shared/i18n';
import { setThemeMode, useTheme, useThemeMode } from '../../../shared/theme';
import { saveThemeMode } from '../../../shared/theme/themeStorage';
import { ThemeModeCard } from '../components/ThemeModeCard';

// The check becomes a tagged view, so the test can tell which option draws it.
jest.mock('phosphor-react-native', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  function Check() {
    return <View testID="icon-check" />;
  }
  return { ...jest.requireActual<object>('phosphor-react-native'), Check };
});

jest.mock('../../../shared/theme/themeStorage', () => ({
  getSavedThemeMode: jest.fn(async () => null),
  saveThemeMode: jest.fn(async () => undefined),
}));

function Probe() {
  return (
    <ReactNative.Text testID="mode">
      {useThemeMode()}/{useTheme().name}
    </ReactNative.Text>
  );
}

const TOUCH = {
  nativeEvent: { touches: [], changedTouches: [], target: 1, timestamp: 0 },
  persist: () => undefined,
};

const row = () => screen.getByRole('button', { name: 'Tema' });
// By label, not by role: the group is not an accessible element itself, so VoiceOver keeps the radios.
const groupNamed = (name: string) =>
  screen.queryAllByLabelText(name).find((el) => el.props.accessibilityRole === 'radiogroup') ??
  null;
const group = () => groupNamed('Tema');

beforeEach(async () => {
  await i18n.changeLanguage('ca');
  jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
});

afterEach(async () => {
  await act(async () => setThemeMode('system'));
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe('ThemeModeCard dropdown (TG-967)', () => {
  it('starts closed: a button named «Tema» showing the current theme, not expanded', async () => {
    await render(<ThemeModeCard />);

    expect(row().props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.getByText('Sistema')).toBeOnTheScreen();
    expect(group()).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('tells the current theme to a screen reader as the value of the button', async () => {
    await render(<ThemeModeCard />);

    expect(row().props.accessibilityValue).toMatchObject({ text: 'Sistema' });
  });

  it('shows the focus ring on the focused option only', async () => {
    await render(<ThemeModeCard />);
    await fireEvent.press(row());
    const [first, second] = screen.getAllByRole('radio');

    await fireEvent(second, 'focus');
    expect(JSON.stringify(second.props.style)).toContain('boxShadow');
    expect(JSON.stringify(first.props.style)).not.toContain('boxShadow');

    await fireEvent(second, 'blur');
    expect(JSON.stringify(second.props.style)).not.toContain('boxShadow');
  });

  it('shows the focus ring on the header button only while it is focused', async () => {
    await render(<ThemeModeCard />);
    expect(JSON.stringify(row().props.style)).not.toContain('boxShadow');

    await fireEvent(row(), 'focus');
    expect(JSON.stringify(row().props.style)).toContain('boxShadow');

    await fireEvent(row(), 'blur');
    expect(JSON.stringify(row().props.style)).not.toContain('boxShadow');
  });

  it('draws the check, and the bold name, only on the selected option', async () => {
    await render(<ThemeModeCard />);
    await fireEvent.press(row());
    const radios = screen.getAllByRole('radio');
    const hidden = { includeHiddenElements: true };

    radios.forEach((radio, index) => {
      expect(within(radio).queryAllByTestId('icon-check', hidden)).toHaveLength(
        index === 0 ? 1 : 0,
      );
    });
    const nameStyle = (index: number) =>
      JSON.stringify(within(radios[index]).getByText(['Sistema', 'Clar'][index]).props.style);
    expect(nameStyle(0)).not.toEqual(nameStyle(1));
  });

  it('marks the option being pressed', async () => {
    await render(<ThemeModeCard />);
    await fireEvent.press(row());
    const [first] = screen.getAllByRole('radio');
    const resting = JSON.stringify(first.props.style);

    await fireEvent(first, 'responderGrant', TOUCH);
    expect(JSON.stringify(screen.getAllByRole('radio')[0].props.style)).not.toEqual(resting);
  });

  it('opens a radio group named «Tema» with the five options in order', async () => {
    await render(<ThemeModeCard />);

    await fireEvent.press(row());

    expect(row().props.accessibilityState).toMatchObject({ expanded: true });
    expect(group()).toBeOnTheScreen();
    const names = screen.getAllByRole('radio').map((radio) => radio.props.accessibilityLabel);
    expect(names).toEqual(['Sistema', 'Clar', 'Posta', 'Fosc', 'Vermell']);
  });

  it('tells the selected option by state: «Sistema» at first', async () => {
    await render(<ThemeModeCard />);
    await fireEvent.press(row());

    expect(screen.getByRole('radio', { name: 'Sistema' })).toBeChecked();
    for (const name of ['Clar', 'Posta', 'Fosc', 'Vermell']) {
      expect(screen.getByRole('radio', { name })).not.toBeChecked();
    }
  });

  it.each([
    ['Clar', 'light', 'dia'],
    ['Posta', 'posta', 'posta'],
    ['Fosc', 'dark', 'nit'],
    ['Vermell', 'vermell', 'vermell'],
  ])(
    'choosing «%s» changes the theme, saves it, closes it and shows the new name',
    async (label, mode, name) => {
      await render(
        <>
          <ThemeModeCard />
          <Probe />
        </>,
      );
      await fireEvent.press(row());

      await fireEvent.press(screen.getByRole('radio', { name: label }));

      expect(screen.getByTestId('mode')).toHaveTextContent(`${mode}/${name}`);
      expect(saveThemeMode).toHaveBeenCalledWith(mode);
      expect(row().props.accessibilityState).toMatchObject({ expanded: false });
      expect(group()).toBeNull();
      expect(screen.queryByRole('radio')).toBeNull();
      expect(screen.getByText(label)).toBeOnTheScreen();
    },
  );

  it('pressing the open row closes it without changing the theme', async () => {
    await render(
      <>
        <ThemeModeCard />
        <Probe />
      </>,
    );
    await fireEvent.press(row());

    await fireEvent.press(row());

    expect(row().props.accessibilityState).toMatchObject({ expanded: false });
    expect(group()).toBeNull();
    expect(screen.getByTestId('mode')).toHaveTextContent('system/dia');
  });

  it('has a touch target of at least 44 points', async () => {
    await render(<ThemeModeCard />);

    expect(row()).toHaveStyle({ minHeight: 48 });
  });

  it.each([
    ['es', 'Tema', ['Sistema', 'Claro', 'Atardecer', 'Oscuro', 'Rojo']],
    ['en', 'Theme', ['System', 'Light', 'Sunset', 'Dark', 'Red']],
  ])('is translated to %s', async (lng, title, labels) => {
    await i18n.changeLanguage(lng);
    await render(<ThemeModeCard />);

    await fireEvent.press(screen.getByRole('button', { name: title }));

    expect(groupNamed(title)).toBeOnTheScreen();
    const names = screen.getAllByRole('radio').map((radio) => radio.props.accessibilityLabel);
    expect(names).toEqual(labels);
  });
});
