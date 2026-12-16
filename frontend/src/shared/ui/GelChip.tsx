import { LinearGradient } from 'expo-linear-gradient';
import { Check } from 'phosphor-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { focusRingShadow, useTheme } from '../theme';

/** Same limit as GelButton: the highlight never lightens the body under the text. */
const HIGHLIGHT_HEIGHT = '46%';

interface Props {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** Cannot be pressed; shown dimmed and announced as disabled. */
  disabled?: boolean;
  /**
   * `checkbox` (default) for a choice the person can turn on and off; `radio` for one option
   * of a single choice, inside a `radiogroup` (WCAG 4.1.2). Same look and `checked` state.
   */
  role?: 'checkbox' | 'radio';
  testID?: string;
}

/**
 * Chip of a choice (TG-51), announced as a checkbox or, in a single choice, as a radio. Chosen, it is gel with a tick
 * (not only colour tells it apart); not chosen, a thin glass-coloured rim like QuietButton.
 */
export function GelChip({
  label,
  selected,
  onPress,
  disabled = false,
  role = 'checkbox',
  testID,
}: Props) {
  const theme = useTheme();
  const { gel, surface, text, focusRing } = theme.colors;
  const [focused, setFocused] = useState(false);
  // Keyboard focus ring (WCAG 2.4.7) first, then the shadow of the gel when chosen.
  const shadows = [focused && focusRingShadow(focusRing), selected && `0 4px 12px ${gel.rim}99`]
    .filter(Boolean)
    .join(', ');
  const color = selected ? gel.text : text.primary;

  return (
    <Pressable
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        minHeight: theme.touch.min,
        borderRadius: theme.radii.pill,
        borderWidth: 1,
        borderColor: selected ? gel.rim : surface.glassBorder,
        overflow: 'hidden',
        opacity: disabled ? 0.6 : 1,
        boxShadow: shadows || undefined,
      }}
    >
      {({ pressed }) => (
        <>
          {selected && (
            <>
              <LinearGradient
                colors={pressed ? [gel.bodyPressed, gel.bodyPressed] : gel.body}
                style={StyleSheet.absoluteFill}
              />
              <LinearGradient
                colors={gel.highlight}
                style={[styles.highlight, { height: HIGHLIGHT_HEIGHT }]}
                pointerEvents="none"
              />
            </>
          )}
          {!selected && pressed && (
            <View
              style={[StyleSheet.absoluteFill, { backgroundColor: surface.onGlass }]}
              pointerEvents="none"
            />
          )}
          <View
            style={[
              styles.content,
              {
                gap: theme.spacing.xs,
                paddingHorizontal: theme.spacing.md,
                paddingVertical: theme.spacing.sm,
              },
            ]}
          >
            {selected && <Check size={theme.iconSizes.sm} color={color} weight="bold" />}
            <Text style={[theme.typography.bodyStrong, styles.label, { color }]}>{label}</Text>
          </View>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  highlight: { position: 'absolute', top: 0, left: 0, right: 0 },
  content: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  label: { flexShrink: 1, textAlign: 'center' },
});
