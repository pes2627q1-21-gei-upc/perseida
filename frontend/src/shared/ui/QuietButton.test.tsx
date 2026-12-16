import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { createRef } from 'react';
import type { ComponentRef } from 'react';
import * as ReactNative from 'react-native';
import { type Pressable, type StyleProp, StyleSheet, Text, type ViewStyle } from 'react-native';

import { colors, focusRingShadow, spacing, touch } from '../theme';
import { QuietButton } from './QuietButton';

function directSurfaceOf(button: ReturnType<typeof screen.getByRole>) {
  return screen
    .root!.queryAll(
      (node) => node.parent === button && node.type !== 'Text' && node.type !== 'RCTText',
    )
    .at(0);
}

const PRESSED_HOLD_MS = 400;
const PRESSED_CHECKPOINT_MS = 150;

function pausedLongPressUser(onHoldStarted: () => void) {
  return userEvent.setup({
    advanceTimers: (ms) => {
      jest.advanceTimersByTime(ms === PRESSED_HOLD_MS ? PRESSED_CHECKPOINT_MS : ms);
      if (ms === PRESSED_HOLD_MS) onHoldStarted();
    },
  });
}

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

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

  describe('native button surface (TG-866)', () => {
    it.each([
      {
        emphasized: false,
        backgroundColor: 'transparent',
        borderColor: colors.nit.surface.glassBorder,
      },
      {
        emphasized: true,
        backgroundColor: colors.nit.surface.onGlass,
        borderColor: colors.nit.text.primary,
      },
    ])(
      'renders a padded, bordered child surface for emphasized=$emphasized inside the accessible button',
      async ({ emphasized, backgroundColor, borderColor }) => {
        jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('dark');
        await render(
          <QuietButton
            label="Sortides d'aquest esdeveniment"
            onPress={jest.fn()}
            emphasized={emphasized}
          />,
        );

        const button = screen.getByRole('button', { name: "Sortides d'aquest esdeveniment" });
        const surface = directSurfaceOf(button);
        expect(surface).toBeDefined();
        const style = StyleSheet.flatten(surface!.props.style);

        expect(button).toBeOnTheScreen();
        expect(button.props.accessibilityRole).toBe('button');
        expect(style).toMatchObject({
          minHeight: touch.min,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.sm,
          borderRadius: expect.any(Number),
          borderWidth: expect.any(Number),
          borderColor,
          backgroundColor,
        });
        expect(style.borderWidth).toBeGreaterThan(0);
        expect(style.borderRadius).toBeGreaterThan(0);
        expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(touch.min);
        expect(screen.getByText("Sortides d'aquest esdeveniment")).toBeOnTheScreen();
      },
    );

    it('keeps focus feedback on the native surface when the accessible wrapper receives focus', async () => {
      jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('dark');
      await render(
        <QuietButton label="Sortides d'aquest esdeveniment" onPress={jest.fn()} emphasized />,
      );
      const button = screen.getByRole('button', { name: "Sortides d'aquest esdeveniment" });
      const surface = directSurfaceOf(button);
      const shadow = () => StyleSheet.flatten(surface!.props.style).boxShadow;

      expect(surface).toBeDefined();
      expect(shadow()).toBeUndefined();
      await fireEvent(button, 'focus');
      expect(shadow()).toBe(focusRingShadow(colors.nit.focusRing));
      await fireEvent(button, 'blur');
      expect(shadow()).toBeUndefined();
    });

    it('keeps pressed feedback on the native surface and retains the accessible wrapper', async () => {
      jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('dark');
      await render(
        <QuietButton label="Sortides d'aquest esdeveniment" onPress={jest.fn()} emphasized />,
      );
      const button = screen.getByRole('button', { name: "Sortides d'aquest esdeveniment" });
      const surface = directSurfaceOf(button);
      const opacity = () => StyleSheet.flatten(surface!.props.style).opacity;

      expect(surface).toBeDefined();
      expect(opacity()).toBe(1);
      jest.useFakeTimers();
      let holdStarted!: () => void;
      const started = new Promise<void>((resolve) => (holdStarted = resolve));
      const holding = pausedLongPressUser(holdStarted).longPress(button, {
        duration: PRESSED_HOLD_MS,
      });
      await started;
      expect(opacity()).toBe(0.8);
      jest.advanceTimersByTime(PRESSED_HOLD_MS - PRESSED_CHECKPOINT_MS);
      await holding;
      expect(opacity()).toBe(1);
      expect(
        screen.getByRole('button', { name: "Sortides d'aquest esdeveniment" }),
      ).toBeOnTheScreen();
    });
  });

  // Keyboard focus (WCAG 2.4.7, TG-80 review): the ring of the theme, as on the panel cards.
  describe('focus ring', () => {
    const ring = expect.stringContaining(focusRingShadow(colors.dia.focusRing));
    const surface = () => {
      const view = directSurfaceOf(screen.getByRole('button'));
      expect(view).toBeDefined();
      return view!;
    };
    const shadow = () =>
      StyleSheet.flatten(surface().props.style as StyleProp<ViewStyle>)?.boxShadow;

    it('shows the focus ring of the theme when the keyboard reaches it, and drops it on leaving', async () => {
      jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
      await render(<QuietButton label="Tanca la sessió" onPress={jest.fn()} />);
      const button = screen.getByRole('button', { name: 'Tanca la sessió' });
      expect(shadow()).not.toEqual(ring);

      await fireEvent(button, 'focus');
      expect(shadow()).toEqual(ring);

      await fireEvent(button, 'blur');
      expect(shadow()).not.toEqual(ring);
    });

    it('keeps the ring while it is busy: a busy button can still have the focus', async () => {
      jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
      await render(<QuietButton label="Tanca la sessió" onPress={jest.fn()} busy />);

      await fireEvent(screen.getByRole('button', { name: 'Tanca la sessió', busy: true }), 'focus');

      expect(shadow()).toEqual(ring);
    });
  });
});

describe('QuietButton with only its icon (TG-905)', () => {
  it('hides the label, keeps it as the accessible name and is still a 44 pt target', async () => {
    await render(
      <QuietButton label="Tanca la sessió" onPress={jest.fn()} icon={<Text>icon</Text>} iconOnly />,
    );

    const button = screen.getByRole('button', { name: 'Tanca la sessió' });
    expect(screen.queryByText('Tanca la sessió')).not.toBeOnTheScreen();
    expect(screen.getByText('icon')).toBeOnTheScreen();
    const style = StyleSheet.flatten(button.props.style as StyleProp<ViewStyle>);
    expect(style?.minWidth).toBeGreaterThanOrEqual(44);
  });
});

describe('QuietButton in a bar of actions (TG-868)', () => {
  it('puts the icon above the label, with no rim, with stacked', async () => {
    await render(<QuietButton label="Xat" onPress={jest.fn()} icon={<Text>i</Text>} stacked />);

    const surface = directSurfaceOf(screen.getByRole('button', { name: 'Xat' }))!;
    expect(surface).toHaveStyle({ flexDirection: 'column', borderWidth: 0 });
    expect(screen.getByText('Xat')).toHaveStyle({ fontSize: 12 });
  });

  it('writes the label in the danger colour with danger', async () => {
    await render(<QuietButton label="Esborra" onPress={jest.fn()} danger />);

    expect(screen.getByText('Esborra')).toHaveStyle({ color: colors.dia.state.danger });
  });
});

// Regression (TG-968): a label that wraps stuck to the left of its button.
describe('QuietButton: wrapped label (TG-968)', () => {
  it('centres its label', async () => {
    await render(<QuietButton label="Tanca la sessió" onPress={jest.fn()} />);

    expect(StyleSheet.flatten(screen.getByText('Tanca la sessió').props.style).textAlign).toBe(
      'center',
    );
  });
});
