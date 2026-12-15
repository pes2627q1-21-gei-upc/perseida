import { type ComponentRef, type ReactNode, type Ref, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { focusRingShadow, useTheme } from '../theme';

/** Opacity of the button while it is disabled or busy (the same as GelIconButton). */
const DISABLED_OPACITY = 0.6;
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
  /** The action is not available now (for example, already done): announced as disabled, taps ignored. */
  disabled?: boolean;
  /** Ref of the button, to move the focus back to it (WCAG 2.4.3). */
  buttonRef?: Ref<ComponentRef<typeof Pressable>>;
}

/**
 * Compact secondary action (TG-929): a 32 pt glass circle with an icon and a small label under
 * it, inside a touch target of at least `touch.min`. Gel stays for the main action of a screen.
 */
export function ActionIconButton({
  testID,
  label,
  icon,
  onPress,
  tone = 'default',
  accessibilityHint,
  busy = false,
  disabled = false,
  buttonRef,
}: Props) {
  const theme = useTheme();
  const { surface, text, state, focusRing } = theme.colors;
  const inactive = busy || disabled;
  const [focused, setFocused] = useState(false);
  const color = tone === 'danger' ? state.danger : text.primary;

  const look = {
    // Purely decorative layout, not mutated.
    // Stryker disable all
    button: {
      minHeight: theme.touch.min,
      minWidth: theme.touch.min,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      paddingHorizontal: theme.spacing.xs,
    },
    // Stryker restore all
    column: {
      // Stryker disable all
      alignItems: 'center' as const,
      gap: theme.spacing.xs,
      borderRadius: theme.radii.md,
      // Stryker restore all
      boxShadow: focused ? focusRingShadow(focusRing) : undefined,
    },
    circle: (pressed: boolean) => ({
      // Stryker disable all
      width: theme.iconSizes.lg,
      height: theme.iconSizes.lg,
      borderRadius: theme.radii.pill,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      borderWidth: 1,
      // Stryker restore all
      borderColor: tone === 'danger' ? state.danger : surface.glassBorder,
      backgroundColor: pressed ? surface.onGlass : surface.glassSolid,
      opacity: inactive ? DISABLED_OPACITY : 1,
    }),
    // On solid glass: the label is drawn outside the circle, over scenes (the sky of the dusk
    // theme gives 2.33:1 to the text colour) that a card or a panel do not always cover.
    label: {
      // Stryker disable all
      ...theme.typography.caption,
      fontSize: LABEL_SIZE,
      backgroundColor: surface.glassSolid,
      borderRadius: theme.radii.sm,
      paddingHorizontal: theme.spacing.xs,
      overflow: 'hidden' as const,
      // Stryker restore all
      color,
    },
  };

  return (
    <Pressable
      ref={buttonRef}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ busy, disabled }}
      onPress={() => {
        if (!inactive) onPress();
      }}
      disabled={disabled}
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
