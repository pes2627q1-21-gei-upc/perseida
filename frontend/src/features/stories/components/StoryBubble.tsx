import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { focusRingShadow, useTheme } from '../../../shared/theme';

/** Side of the glass bubble; with its ring it is well over the minimum touch target. */
export const BUBBLE_SIZE = 64;

interface Props {
  /** Visible text under the bubble. */
  caption: string;
  accessibilityLabel: string;
  onPress: () => void;
  /** Ring of light around the bubble: a photo not opened yet. */
  ring?: boolean;
  ringTestID?: string;
  /** An action is in progress: announced as busy, and taps are ignored. */
  busy?: boolean;
  /** What is inside the bubble: a photo or an icon. */
  children: ReactNode;
}

/** A round glass control with a caption: one 24-hour photo, or the button to add one. */
export function StoryBubble({
  caption,
  accessibilityLabel,
  onPress,
  ring = false,
  ringTestID,
  busy = false,
  children,
}: Props) {
  const { colors, spacing, typography } = useTheme();
  const [focused, setFocused] = useState(false);

  // Visual only, not mutated.
  // Stryker disable all
  const look = {
    bubble: [
      styles.bubble,
      { borderColor: colors.surface.glassBorder, backgroundColor: colors.surface.onGlass },
    ],
    caption: [typography.caption, styles.caption, { color: colors.text.primary }],
  };
  // Stryker restore all

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy }}
      onPress={() => {
        if (!busy) onPress();
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.item, { gap: spacing.xs }]}
    >
      <View
        testID={ringTestID}
        style={[
          styles.ring,
          {
            // `brand` keeps 3:1 against the glass on every theme (WCAG 1.4.11).
            borderColor: ring ? colors.brand : 'transparent',
            boxShadow: focused ? focusRingShadow(colors.focusRing) : undefined,
          },
        ]}
      >
        <View style={look.bubble}>
          {children}
          <LinearGradient colors={colors.map.gloss} style={styles.gloss} pointerEvents="none" />
        </View>
      </View>
      <Text numberOfLines={1} style={look.caption}>
        {caption}
      </Text>
    </Pressable>
  );
}

// Visual styles, not mutated.
// Stryker disable all
const styles = StyleSheet.create({
  item: { alignItems: 'center', width: BUBBLE_SIZE + 16 },
  ring: { borderWidth: 3, borderRadius: 999, padding: 2 },
  bubble: {
    width: BUBBLE_SIZE,
    height: BUBBLE_SIZE,
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gloss: { position: 'absolute', top: 0, left: '8%', right: '8%', height: '44%' },
  caption: { alignSelf: 'stretch', textAlign: 'center' },
});
