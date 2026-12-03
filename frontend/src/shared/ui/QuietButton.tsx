import type { ComponentRef, ReactNode, Ref } from 'react';
import { Pressable, Text } from 'react-native';

import { useTheme } from '../theme';

interface Props {
  label: string;
  onPress: () => void;
  accessibilityHint?: string;
  /** Decorative icon before the label; the label carries the meaning. */
  icon?: ReactNode;
  /** An action is in progress: the button is announced as busy and ignores taps. */
  busy?: boolean;
  /** Cannot be pressed (WCAG 4.1.2); say why with `accessibilityHint` and a visible text. */
  disabled?: boolean;
  /** Lets the caller give the focus back to the button after a dialog closes. */
  buttonRef?: Ref<ComponentRef<typeof Pressable>>;
}

/**
 * Secondary action: a pill with only a thin glass-coloured rim, no gel and no glass layer.
 * Gel is for the main action of a screen and glass is for floating layers (principis.md).
 */
export function QuietButton({
  label,
  onPress,
  accessibilityHint,
  icon,
  busy = false,
  disabled = false,
  buttonRef,
}: Props) {
  const theme = useTheme();
  const { surface, text } = theme.colors;
  const isDisabled = disabled || busy;

  return (
    <Pressable
      ref={buttonRef}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy }}
      disabled={isDisabled}
      onPress={onPress}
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
        opacity: isDisabled ? 0.6 : 1,
      })}
    >
      {icon}
      <Text style={[theme.typography.bodyStrong, { color: text.primary }]}>{label}</Text>
    </Pressable>
  );
}
