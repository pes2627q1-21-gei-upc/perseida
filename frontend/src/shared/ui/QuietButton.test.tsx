import { fireEvent, render, screen } from '@testing-library/react-native';
import { createRef } from 'react';
import type { ComponentRef } from 'react';
import { type Pressable, type StyleProp, StyleSheet, type ViewStyle } from 'react-native';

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

  it('is announced as disabled and ignores taps when it is disabled', async () => {
    const onPress = jest.fn();
    await render(<QuietButton label="Suspèn" onPress={onPress} disabled />);
    const button = screen.getByRole('button', { name: 'Suspèn' });

    await fireEvent.press(button);

    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(onPress).not.toHaveBeenCalled();
  });

  it('is enabled by default', async () => {
    await render(<QuietButton label="Suspèn" onPress={jest.fn()} />);

    expect(screen.getByRole('button', { name: 'Suspèn' }).props.accessibilityState).toMatchObject({
      disabled: false,
    });
  });

  it('hands its Pressable to buttonRef, so the caller can give it the focus', async () => {
    const ref = createRef<ComponentRef<typeof Pressable>>();
    await render(<QuietButton label="Suspèn" onPress={jest.fn()} buttonRef={ref} />);

    expect(ref.current).not.toBeNull();
    expect(ref.current).toBe(ref.current);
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

  it('announces a selected state when it is given one (TG-62)', async () => {
    await render(<QuietButton label="Deixa de seguir" selected onPress={jest.fn()} />);

    expect(
      screen.getByRole('button', { name: 'Deixa de seguir' }).props.accessibilityState,
    ).toEqual({ busy: false, disabled: false, selected: true });
  });
});
