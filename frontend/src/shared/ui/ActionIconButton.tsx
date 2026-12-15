import { type ReactNode, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { focusRingShadow, useTheme } from '../theme';

/** Side of the round glass that holds the icon (iconSizes.lg). */
const CIRCLE = 32;
/** Size of the small label under the icon. */
const LABEL_SIZE = 11;

interface Props {
  testID?: string;
  /** What the action does: its accessible name and the small text under the icon. */
  label: string;
  /** Decorative icon of size iconSizes.sm or md; give it the colour of `tone` (`useTheme`). */
  icon: ReactNode;
  onPress: () => void;
  /** `danger` is for the actions that destroy something, such as deleting. */
  tone?: 'default' | 'danger';
  accessibilityHint?: string;
  /** An action is in progress: announced as busy, taps are ignored (it keeps the focus). */
  busy?: boolean;
}

/**
 * Compact secondary action (TG-929): a 32 pt glass circle with an icon and a small label under
 * it, inside a touch target of at least 44 pt. Gel stays for the main action of a screen.
 */
export function ActionIconButton({
  testID,
  label,
  icon,
  onPress,
  tone = 'default',
  accessibilityHint,
  busy = false,
}: Props) {
  const theme = useTheme();
  const { surface, text, state, focusRing } = theme.colors;
  const [focused, setFocused] = useState(false);
  const color = tone === 'danger' ? state.danger : text.primary;

  // Visual only, not mutated.
  // Stryker disable all
  const look = {
    button: {
      minHeight: theme.touch.min,
      minWidth: theme.touch.min,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      paddingHorizontal: theme.spacing.xs,
    },
    column: {
      alignItems: 'center' as const,
      gap: theme.spacing.xs,
      borderRadius: theme.radii.md,
      boxShadow: focused ? focusRingShadow(focusRing) : undefined,
    },
    circle: (pressed: boolean) => ({
      width: CIRCLE,
      height: CIRCLE,
      borderRadius: theme.radii.pill,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      borderWidth: 1,
      borderColor: tone === 'danger' ? state.danger : surface.glassBorder,
      backgroundColor: pressed ? surface.onGlass : surface.glassSolid,
      opacity: busy ? 0.6 : 1,
    }),
    // On solid glass: the label is drawn outside the circle, over scenes (the sky of the dusk
    // theme gives 2.33:1 to the text colour) that a card or a panel do not always cover.
    label: {
      ...theme.typography.caption,
      fontSize: LABEL_SIZE,
      lineHeight: 14,
      color,
      backgroundColor: surface.glassSolid,
      borderRadius: theme.radii.sm,
      paddingHorizontal: theme.spacing.xs,
      overflow: 'hidden' as const,
    },
  };
  // Stryker restore all

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ busy }}
      onPress={() => {
        if (!busy) onPress();
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={look.button}
    >
      {({ pressed }) => (
        <View pointerEvents="none" style={look.column}>
          <View style={look.circle(pressed)}>{icon}</View>
          <Text style={look.label}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}
