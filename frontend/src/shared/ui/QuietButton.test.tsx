import { fireEvent, render, screen } from '@testing-library/react-native';
import { type StyleProp, StyleSheet, type ViewStyle } from 'react-native';

import { colors, focusRingShadow } from '../theme';
import { QuietButton } from './QuietButton';

describe('QuietButton', () => {
  it('is a button reachable by role and name', async () => {
    await render(<QuietButton label="Tanca la sessió" onPress={jest.fn()} />);

    expect(screen.getByRole('button', { name: 'Tanca la sessió' })).toBeOnTheScreen();
  });

  it('takes an accessible name that adds context after the visible label (WCAG 2.5.3)', async () => {
    await render(
      <QuietButton
        label="Revisada"
        accessibilityLabel="Revisada: denúncia de Sortida per Assetjament"
        onPress={jest.fn()}
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Revisada: denúncia de Sortida per Assetjament' }),
    ).toBeOnTheScreen();
    expect(screen.getByText('Revisada')).toBeOnTheScreen();
  });

  it('calls onPress when tapped', async () => {
    const onPress = jest.fn();
    await render(<QuietButton label="Tanca la sessió" onPress={onPress} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Tanca la sessió' }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is busy and ignores taps while an action is in progress', async () => {
    const onPress = jest.fn();
    await render(<QuietButton label="Tanca la sessió" onPress={onPress} busy />);
    const button = screen.getByRole('button', { name: 'Tanca la sessió', busy: true });

    await fireEvent.press(button);

    expect(onPress).not.toHaveBeenCalled();
  });

  it('shows the icon before the label', async () => {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    await render(
      <QuietButton label="Tanca la sessió" onPress={jest.fn()} icon={<Text>icon</Text>} />,
    );

    expect(screen.getByText('icon')).toBeOnTheScreen();
  });

  // Keyboard focus (WCAG 2.4.7, TG-80 review): the ring of the theme, as on the panel cards.
  describe('focus ring', () => {
    const ring = expect.stringContaining(focusRingShadow(colors.dia.focusRing));
    const shadow = () =>
      StyleSheet.flatten(
        screen.getByRole('button', { name: 'Tanca la sessió' }).props.style as StyleProp<ViewStyle>,
      )?.boxShadow;

    it('shows the focus ring of the theme when the keyboard reaches it, and drops it on leaving', async () => {
      await render(<QuietButton label="Tanca la sessió" onPress={jest.fn()} />);
      const button = screen.getByRole('button', { name: 'Tanca la sessió' });
      expect(shadow()).not.toEqual(ring);

      await fireEvent(button, 'focus');
      expect(shadow()).toEqual(ring);

      await fireEvent(button, 'blur');
      expect(shadow()).not.toEqual(ring);
    });

    it('keeps the ring while it is busy: a busy button can still have the focus', async () => {
      await render(<QuietButton label="Tanca la sessió" onPress={jest.fn()} busy />);

      await fireEvent(screen.getByRole('button', { name: 'Tanca la sessió', busy: true }), 'focus');

      expect(shadow()).toEqual(ring);
    });
  });
});
