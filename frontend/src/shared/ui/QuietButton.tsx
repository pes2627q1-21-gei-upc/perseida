import { type ReactNode, useState } from 'react';
import { Pressable, Text } from 'react-native';

import { focusRingShadow, useTheme } from '../theme';

interface Props {
  label: string;
  onPress: () => void;
  /** Accessible name when the visible label needs context; it must start with the label (WCAG 2.5.3). */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Decorative icon before the label; the label carries the meaning. */
  icon?: ReactNode;
  /** An action is in progress: the button is announced as busy and ignores taps. */
  busy?: boolean;
}

/**
 * Secondary action: a pill with only a thin glass-coloured rim, no gel and no glass layer.
 * Gel is for the main action of a screen and glass is for floating layers (principis.md).
 */
export function QuietButton({
  label,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  icon,
  busy = false,
}: Props) {
  const theme = useTheme();
  const { surface, text, focusRing } = theme.colors;
  const [focused, setFocused] = useState(false);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: busy, busy }}
      // No `disabled` prop on purpose: a disabled Pressable drops out of the keyboard order, and
      // the button the user just pressed would lose the focus. It is announced as disabled and
      // busy, and the press is ignored here.
      onPress={() => {
        if (!busy) onPress();
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => ({
        minHeight: theme.touch.min,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: theme.spacing.sm,
        paddingHorizontal: theme.spacing.lg,
        paddingVertical: theme.spacing.sm,
        borderRadius: theme.radii.pill,
        borderWidth: 1,
        borderColor: surface.glassBorder,
        backgroundColor: pressed ? surface.onGlass : 'transparent',
        opacity: busy ? 0.6 : 1,
        // Keyboard focus (WCAG 2.4.7), also while busy: a busy button can still hold the focus.
        boxShadow: focused ? focusRingShadow(focusRing) : undefined,
      })}
    >
      {icon}
      <Text style={[theme.typography.bodyStrong, { color: text.primary }]}>{label}</Text>
    </Pressable>
  );
}
