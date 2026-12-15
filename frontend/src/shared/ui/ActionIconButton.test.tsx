import { fireEvent, render, screen } from '@testing-library/react-native';
import { type ComponentRef, createRef } from 'react';
import * as ReactNative from 'react-native';
import {
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { colors } from '../theme';
import { ActionIconButton } from './ActionIconButton';

const LABEL = 'Esborra';
const icon = <Text testID="icon">icona</Text>;

function textColorOf(node: ReturnType<typeof screen.getByText>) {
  return StyleSheet.flatten(node.props.style as StyleProp<TextStyle>)?.color;
}

describe('ActionIconButton (TG-929 accions compactes amb icones)', () => {
  it('is a button named by its label, and shows that label as a small text under the icon', async () => {
    await render(<ActionIconButton label={LABEL} icon={icon} onPress={jest.fn()} />);

    expect(screen.getByRole('button', { name: LABEL })).toBeOnTheScreen();
    expect(screen.getByTestId('icon')).toBeOnTheScreen();
    const text = screen.getByText(LABEL);
    expect(text).toBeOnTheScreen();
    const fontSize = StyleSheet.flatten(text.props.style as StyleProp<TextStyle>)?.fontSize;
    expect(fontSize).toBeGreaterThanOrEqual(10);
    expect(fontSize).toBeLessThanOrEqual(12);
  });

  it('draws the icon inside a 32 pt circle', async () => {
    await render(<ActionIconButton label={LABEL} icon={icon} onPress={jest.fn()} />);

    // The icon sits in a view 32 x 32 pt, fully round.
    const circles = screen.root!.queryAll((node) => {
      const style = StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>);
      return style?.width === 32 && style?.height === 32;
    });
    expect(circles.length).toBeGreaterThan(0);
    const roundStyle = StyleSheet.flatten(circles[0]!.props.style as StyleProp<ViewStyle>);
    expect(roundStyle?.borderRadius).toBeGreaterThanOrEqual(16);
  });

  it.each(['default', 'danger'] as const)(
    'paints the %s label on solid glass, so it reads at 4.5:1 on any scene (WCAG 1.4.3)',
    async (tone) => {
      await render(<ActionIconButton label={LABEL} icon={icon} tone={tone} onPress={jest.fn()} />);

      const style = StyleSheet.flatten(screen.getByText(LABEL).props.style as StyleProp<TextStyle>);
      expect(style?.backgroundColor).toBe(colors.dia.surface.glassSolid);
    },
  );

  it('calls onPress when tapped', async () => {
    const onPress = jest.fn();
    await render(<ActionIconButton label={LABEL} icon={icon} onPress={onPress} />);

    await fireEvent.press(screen.getByRole('button', { name: LABEL }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is a touch target of at least 44 pt although the circle is 32 (WCAG 2.5.8)', async () => {
    await render(<ActionIconButton label={LABEL} icon={icon} onPress={jest.fn()} />);

    const style = StyleSheet.flatten(
      screen.getByRole('button', { name: LABEL }).props.style as StyleProp<ViewStyle>,
    );
    expect(style?.minHeight).toBeGreaterThanOrEqual(44);
    expect(style?.minWidth).toBeGreaterThanOrEqual(44);
  });

  it('passes the optional hint and testID on to the button', async () => {
    await render(
      <ActionIconButton
        label={LABEL}
        icon={icon}
        onPress={jest.fn()}
        accessibilityHint="Esborra la teva publicació"
        testID="delete-post"
      />,
    );

    const button = screen.getByRole('button', { name: LABEL });
    expect(button.props.accessibilityHint).toBe('Esborra la teva publicació');
    expect(screen.getByTestId('delete-post')).toBe(button);
  });

  it('has no hint when none is given', async () => {
    await render(<ActionIconButton label={LABEL} icon={icon} onPress={jest.fn()} />);

    expect(screen.getByRole('button', { name: LABEL }).props.accessibilityHint).toBeUndefined();
  });

  it('while busy, is announced as busy and ignores taps', async () => {
    const onPress = jest.fn();
    await render(<ActionIconButton label={LABEL} icon={icon} onPress={onPress} busy />);
    const button = screen.getByRole('button', { name: LABEL });

    expect(button.props.accessibilityState).toMatchObject({ busy: true });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('is not busy by default', async () => {
    await render(<ActionIconButton label={LABEL} icon={icon} onPress={jest.fn()} />);

    expect(screen.getByRole('button', { name: LABEL })).not.toBeBusy();
  });

  it('tone danger colours the label with the danger colour of the theme; the default tone does not', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    await render(
      <>
        <ActionIconButton label="Perill" icon={icon} onPress={jest.fn()} tone="danger" />
        <ActionIconButton label="Normal" icon={icon} onPress={jest.fn()} />
      </>,
    );

    expect(textColorOf(screen.getByText('Perill'))).toBe(colors.dia.state.danger);
    expect(textColorOf(screen.getByText('Normal'))).not.toBe(colors.dia.state.danger);
  });

  it('keyboard focus shows a visible ring and drops it on leaving (WCAG 2.4.7)', async () => {
    await render(<ActionIconButton label={LABEL} icon={icon} onPress={jest.fn()} />);
    const button = screen.getByRole('button', { name: LABEL });
    const ring = () =>
      screen.root!.queryAll((node) => {
        const style = StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>);
        return typeof style?.boxShadow === 'string' && style.boxShadow.length > 0;
      }).length;
    const before = ring();

    await fireEvent(button, 'focus');
    expect(ring()).toBeGreaterThan(before);

    await fireEvent(button, 'blur');
    expect(ring()).toBe(before);
  });

  function circleOpacity() {
    const circle = screen.root!.queryAll((node) => {
      const style = StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>);
      return style?.width === 32 && style?.height === 32;
    })[0]!;
    return StyleSheet.flatten(circle.props.style as StyleProp<ViewStyle>)?.opacity;
  }

  it('when disabled, is announced as disabled, ignores taps and is dimmed like the other buttons', async () => {
    const onPress = jest.fn();
    await render(<ActionIconButton label={LABEL} icon={icon} onPress={onPress} disabled />);
    const button = screen.getByRole('button', { name: LABEL });

    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
    expect(circleOpacity()).toBe(0.6);
  });

  it('is enabled and fully opaque by default; busy dims it too', async () => {
    const view = await render(<ActionIconButton label={LABEL} icon={icon} onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: LABEL }).props.accessibilityState).toMatchObject({
      disabled: false,
    });
    expect(circleOpacity()).toBe(1);

    await view.rerender(<ActionIconButton label={LABEL} icon={icon} onPress={jest.fn()} busy />);
    expect(circleOpacity()).toBe(0.6);
  });
});

describe('ActionIconButton, buttonRef (TG-929 review, criteri 7)', () => {
  it('hands its Pressable to buttonRef, so the caller can give it the focus', async () => {
    const ref = createRef<ComponentRef<typeof Pressable>>();
    await render(
      <ActionIconButton label={LABEL} icon={icon} onPress={jest.fn()} buttonRef={ref} />,
    );

    expect(
      (ref.current as unknown as { props: { accessibilityLabel: string } }).props
        .accessibilityLabel,
    ).toBe(LABEL);
  });
});
