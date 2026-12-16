import { type ComponentRef, type ReactNode, type Ref, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { focusRingShadow, useTheme } from '../theme';

interface Props {
  testID?: string;
  label: string;
  onPress: () => void;
  /** Accessible name when the visible label needs context; it must start with the label (WCAG 2.5.3). */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Decorative icon before the label; the label carries the meaning. */
  icon?: ReactNode;
  /** Round button with only the icon; the label is still its accessible name. */
  iconOnly?: boolean;
  /** An action is in progress: the button is announced as busy and ignores taps (it keeps the focus). */
  busy?: boolean;
  /** Stronger boundary for actions inside a glass panel. */
  emphasized?: boolean;
  /** Cannot be pressed (WCAG 4.1.2); say why with `accessibilityHint` and a visible text. */
  disabled?: boolean;
  /** Lets the caller give the focus back to the button after a dialog closes. */
  buttonRef?: Ref<ComponentRef<typeof Pressable>>;
  /** An item of a bar of actions (TG-868): the icon above a small label, with no rim. */
  stacked?: boolean;
  /** An action that destroys: written in the danger colour, on a surface where it reads. */
  danger?: boolean;
}

/**
 * Secondary action: a pill with only a thin glass-coloured rim, no gel and no glass layer.
 * Gel is for the main action of a screen and glass is for floating layers (principis.md).
 */
export function QuietButton({
  testID,
  label,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  icon,
  iconOnly = false,
  busy = false,
  emphasized = false,
  disabled = false,
  buttonRef,
  stacked = false,
  danger = false,
}: Props) {
  const theme = useTheme();
  const { surface, text, state, focusRing } = theme.colors;
  const [focused, setFocused] = useState(false);
  const isUnavailable = disabled || busy;

  return (
    <Pressable
      testID={testID}
      ref={buttonRef}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isUnavailable, busy }}
      // `disabled` (cannot be used) is the real prop. `busy` is not: a disabled Pressable drops out
      // of the keyboard order, and the button the user just pressed would lose the focus. A busy
      // button is announced as disabled and busy, and the press is ignored here.
      // `undefined`, not `false`: an explicit `disabled` makes Pressable overwrite the state above.
      disabled={disabled || undefined}
      onPress={() => {
        if (!busy) onPress();
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{ minHeight: theme.touch.min, minWidth: iconOnly ? theme.touch.min : undefined }}
    >
      {({ pressed }) => (
        <View
          pointerEvents="none"
          style={{
            minHeight: theme.touch.min,
            minWidth: iconOnly ? theme.touch.min : undefined,
            flexDirection: stacked ? 'column' : 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: stacked ? theme.spacing.xs : theme.spacing.sm,
            paddingHorizontal: iconOnly || stacked ? theme.spacing.sm : theme.spacing.lg,
            paddingVertical: theme.spacing.sm,
            borderRadius: stacked ? theme.radii.md : theme.radii.pill,
            borderWidth: stacked ? 0 : 1,
            borderColor: emphasized ? text.primary : surface.glassBorder,
            backgroundColor: pressed || emphasized ? surface.onGlass : 'transparent',
            opacity: isUnavailable ? 0.6 : pressed && emphasized ? 0.8 : 1,
            // Keyboard focus (WCAG 2.4.7), also while busy: a busy button can still hold the focus.
            boxShadow: focused ? focusRingShadow(focusRing) : undefined,
          }}
        >
          {icon}
          {!iconOnly && (
            <Text
              style={[
                stacked ? theme.typography.caption : theme.typography.bodyStrong,
                { color: danger ? state.danger : text.primary, textAlign: 'center' },
              ]}
            >
              {label}
            </Text>
          )}
        </View>
      )}
    </Pressable>
  );
}
