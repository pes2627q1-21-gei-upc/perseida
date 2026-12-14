import { fireEvent, render, screen } from '@testing-library/react-native';
import { type ComponentRef, createRef } from 'react';
import type { Pressable } from 'react-native';

import { touch, typography } from '../theme';
import { GelButton } from './GelButton';

describe('GelButton', () => {
  it('is a button reachable by role and name', async () => {
    await render(<GelButton label="Continua amb Google" onPress={jest.fn()} />);

    expect(screen.getByRole('button', { name: 'Continua amb Google' })).toBeOnTheScreen();
  });

  it('calls onPress when tapped', async () => {
    const onPress = jest.fn();
    await render(<GelButton label="Continua amb Google" onPress={onPress} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Continua amb Google' }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is busy and disabled, and ignores taps while an action is in progress (WCAG 4.1.2)', async () => {
    const onPress = jest.fn();
    await render(<GelButton label="Continua amb Google" onPress={onPress} busy />);
    const button = screen.getByRole('button', { name: 'Continua amb Google', busy: true });

    expect(button.props.accessibilityState).toEqual({ busy: true, disabled: true });

    await fireEvent.press(button);

    expect(onPress).not.toHaveBeenCalled();
  });

  it('ignores taps when explicitly disabled', async () => {
    const onPress = jest.fn();
    await render(<GelButton label="Continua amb Google" onPress={onPress} disabled />);
    const button = screen.getByRole('button', { name: 'Continua amb Google' });

    expect(button.props.accessibilityState).toEqual({ busy: false, disabled: true });

    await fireEvent.press(button);

    expect(onPress).not.toHaveBeenCalled();
  });

  it('shows the decorative icon before the label', async () => {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    await render(
      <GelButton
        label="Continua amb Google"
        onPress={jest.fn()}
        icon={<Text testID="test-icon">G</Text>}
      />,
    );

    expect(screen.getByTestId('test-icon')).toBeOnTheScreen();
  });

  it('can say more than its visible label to screen readers (TG-62)', async () => {
    await render(
      <GelButton label="Segueix" accessibilityLabel="Segueix Marta Vidal" onPress={jest.fn()} />,
    );

    const button = screen.getByRole('button', { name: 'Segueix Marta Vidal' });
    expect(button.props.accessibilityState).toEqual({ busy: false, disabled: false });
    expect(screen.getByText('Segueix')).toBeOnTheScreen();
  });

  it('hands its Pressable to buttonRef, so the caller can give it the focus (TG-62)', async () => {
    const ref = createRef<ComponentRef<typeof Pressable>>();
    await render(<GelButton label="Segueix" onPress={jest.fn()} buttonRef={ref} />);

    expect(ref.current).not.toBeNull();
  });

  describe('large', () => {
    it('is 64 pt tall with large, so it is an easy target for a main action', async () => {
      await render(<GelButton label="Apunta-m'hi" onPress={jest.fn()} large />);

      expect(screen.getByRole('button', { name: "Apunta-m'hi" })).toHaveStyle({ minHeight: 64 });
    });

    it('keeps the theme minimum touch target without large', async () => {
      await render(<GelButton label="Apunta-m'hi" onPress={jest.fn()} />);

      expect(screen.getByRole('button', { name: "Apunta-m'hi" })).toHaveStyle({
        minHeight: touch.min,
      });
    });

    it('draws the label with the title type with large (TG-868)', async () => {
      await render(<GelButton label="Apunta-m'hi" onPress={jest.fn()} large />);

      expect(screen.getByText("Apunta-m'hi")).toHaveStyle(typography.title);
    });

    it('draws the label with the bodyStrong type without large (TG-868)', async () => {
      await render(<GelButton label="Apunta-m'hi" onPress={jest.fn()} />);

      expect(screen.getByText("Apunta-m'hi")).toHaveStyle(typography.bodyStrong);
    });
  });
});
