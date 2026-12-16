import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { GelIconButton } from './GelIconButton';

const LABEL = 'Envia';
const icon = <Text testID="icon">icona</Text>;

describe('GelIconButton (TG-469)', () => {
  it('is a button named by its label, not by its icon (WCAG 1.1.1, 4.1.2)', async () => {
    await render(<GelIconButton label={LABEL} icon={icon} onPress={jest.fn()} />);

    expect(screen.getByRole('button', { name: LABEL })).toBeOnTheScreen();
  });

  it('calls onPress when tapped', async () => {
    const onPress = jest.fn();
    await render(<GelIconButton label={LABEL} icon={icon} onPress={onPress} />);

    await fireEvent.press(screen.getByRole('button', { name: LABEL }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('when disabled, says so and ignores taps', async () => {
    const onPress = jest.fn();
    await render(<GelIconButton label={LABEL} icon={icon} onPress={onPress} disabled />);
    const button = screen.getByRole('button', { name: LABEL });

    expect(button.props.accessibilityState).toEqual({ disabled: true, busy: false });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('while busy, is announced as busy, shows a spinner instead of the icon and ignores taps', async () => {
    const onPress = jest.fn();
    await render(<GelIconButton label={LABEL} icon={icon} onPress={onPress} busy />);
    const button = screen.getByRole('button', { name: LABEL });

    expect(button.props.accessibilityState).toEqual({ disabled: true, busy: true });
    expect(screen.queryByTestId('icon')).not.toBeOnTheScreen();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('when it opens and closes something, says whether it is open (WCAG 4.1.2)', async () => {
    const { rerender } = await render(
      <GelIconButton label={LABEL} icon={icon} onPress={jest.fn()} expanded={false} />,
    );
    expect(screen.getByRole('button', { name: LABEL })).toBeCollapsed();

    await rerender(<GelIconButton label={LABEL} icon={icon} onPress={jest.fn()} expanded />);
    expect(screen.getByRole('button', { name: LABEL })).toBeExpanded();
  });

  it('is a round, comfortable touch target (WCAG 2.5.8)', async () => {
    await render(<GelIconButton label={LABEL} icon={icon} onPress={jest.fn()} />);

    const style = StyleSheet.flatten(screen.getByRole('button', { name: LABEL }).props.style);
    expect(style.minHeight).toBeGreaterThanOrEqual(48);
    expect(style.width).toBe(style.minHeight);
  });

  it('is a 96 pt circle with large, for the only action of a screen (TG-868)', async () => {
    await render(<GelIconButton label={LABEL} icon={icon} onPress={jest.fn()} large />);

    expect(screen.getByRole('button', { name: LABEL })).toHaveStyle({ width: 96, minHeight: 96 });
  });

  it('draws the icon on a positioned layer above the gel layers, so the web does not paint it behind them', async () => {
    await render(<GelIconButton label={LABEL} icon={icon} onPress={jest.fn()} />);

    const layer = screen.getByTestId('gel-icon-button-icon');
    const style = StyleSheet.flatten(layer.props.style);

    expect(style.position).toBe('relative');
    expect(style.zIndex).toBeGreaterThan(0);
    expect(within(layer).getByTestId('icon')).toBeOnTheScreen();
  });

  it('keeps the busy spinner on that same layer, and the layer does not catch taps', async () => {
    await render(<GelIconButton label={LABEL} icon={icon} onPress={jest.fn()} busy />);

    const layer = screen.getByTestId('gel-icon-button-icon');

    expect(StyleSheet.flatten(layer.props.style).zIndex).toBeGreaterThan(0);
    expect(layer.props.pointerEvents).toBe('none');
    expect(within(layer).queryByTestId('icon')).not.toBeOnTheScreen();
  });

  // The gloss ends where the icon starts, so the icon keeps its contrast on the body.
  it.each([
    ['default', false, 48, 12],
    ['large', true, 96, 32],
  ])(
    '%s: has its exact size and a gloss that stops above the icon',
    async (_, large, size, gloss) => {
      await render(
        <GelIconButton label={LABEL} icon={icon} onPress={jest.fn()} large={large || undefined} />,
      );

      expect(screen.getByRole('button', { name: LABEL })).toHaveStyle({
        width: size,
        minHeight: size,
      });
      expect(screen.getByTestId('gel-icon-button-gloss')).toHaveStyle({ height: gloss });
    },
  );
});
