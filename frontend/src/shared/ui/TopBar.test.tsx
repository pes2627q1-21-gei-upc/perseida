import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { colors } from '../theme/colors';
import { TopBar } from './TopBar';

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

async function renderBar(props: { onTitlePress?: () => void; titleHint?: string } = {}) {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <TopBar title="Laia" testID="bar" onBack={jest.fn()} {...props} />
    </SafeAreaProvider>,
  );
}

describe('TopBar title (TG-669)', () => {
  it('is the header of the screen', async () => {
    await renderBar();

    expect(screen.getByRole('header', { name: 'Laia' })).toBeOnTheScreen();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('is a link, with its hint, when it leads somewhere', async () => {
    const onTitlePress = jest.fn();
    await renderBar({ onTitlePress, titleHint: 'Obre el perfil de Laia' });

    // The header stays, with the link inside it (WCAG 1.3.1).
    // Not an accessibility element itself (it would hide the link), so it is found by its test id.
    const header = screen.getByTestId('bar-title');
    expect(header.props.accessibilityRole).toBe('header');
    const link = within(header).getByRole('link', { name: 'Laia' });
    expect(link.props.accessibilityHint).toBe('Obre el perfil de Laia');
    await fireEvent.press(link);

    expect(onTitlePress).toHaveBeenCalledTimes(1);
  });
});

describe('TopBar surface (TG-833)', () => {
  it('is the opaque glass on Android: it floats over scrolling text, which must not show through', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderBar();

    expect(within(screen.getByTestId('bar-panel')).getByTestId('glass-panel')).toHaveStyle({
      backgroundColor: colors.dia.surface.glassSolid,
    });
  });
});
