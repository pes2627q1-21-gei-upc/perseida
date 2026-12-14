import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '../theme';

const DISABLED_OPACITY = 0.6;

interface Props {
  testID?: string;
  /** What the button does; the icon is decorative. */
  label: string;
  /** Icon of size iconSizes.md in gel.text, e.g. a paper plane to send. */
  icon: ReactNode;
  onPress: () => void;
  accessibilityHint?: string;
  /** Cannot be pressed now: it says so and dims. */
  disabled?: boolean;
  /** An action is in progress: announced as busy, a spinner replaces the icon, taps are ignored. */
  busy?: boolean;
  /** Opens and closes something, such as a menu: whether it is open now (WCAG 4.1.2). */
  expanded?: boolean;
  /** The only action of a screen: a `touch.large` circle, for an icon of iconSizes.lg (TG-868). */
  large?: boolean;
}

/**
 * Round main action with the gel material (TG-469), for a place with room only for an icon,
 * such as sending a message. The gloss stops above an icon of iconSizes.md, so the icon keeps its
 * 3:1 on the body (tokens.md); pressed, the body darkens and the gloss goes, with no change of size.
 */
export function GelIconButton({
  testID,
  label,
  icon,
  onPress,
  accessibilityHint,
  disabled = false,
  busy = false,
  expanded,
  large = false,
}: Props) {
  const { colors, touch, radii, iconSizes } = useTheme();
  const { gel } = colors;
  const size = large ? touch.large : touch.min;
  const iconSize = large ? iconSizes.lg : iconSizes.md;
  const isDisabled = disabled || busy;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy, expanded }}
      // react-native-web 0.21 ignores accessibilityState.expanded: only this one reaches the HTML.
      aria-expanded={expanded}
      disabled={isDisabled}
      onPress={onPress}
      style={[
        styles.button,
        {
          minHeight: size,
          width: size,
          borderRadius: radii.pill,
          boxShadow: `0 6px 16px ${gel.rim}59`,
          opacity: disabled && !busy ? DISABLED_OPACITY : 1,
        },
      ]}
    >
      {({ pressed }) => (
        <>
          <LinearGradient
            colors={pressed ? [gel.bodyPressed, gel.bodyPressed] : gel.body}
            style={StyleSheet.absoluteFill}
          />
          {!pressed && (
            <LinearGradient
              testID="gel-icon-button-gloss"
              colors={gel.highlight}
              pointerEvents="none"
              style={[styles.gloss, { height: (size - iconSize) / 2 }]}
            />
          )}
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              styles.rim,
              { borderRadius: radii.pill, borderColor: gel.rim },
            ]}
          />
          {/* A positioned layer above the gel ones: on the web a bare icon (an svg, not positioned)
              is painted behind the absolute layers and disappears. */}
          <View testID="gel-icon-button-icon" pointerEvents="none" style={styles.icon}>
            {busy ? <ActivityIndicator color={gel.text} /> : icon}
          </View>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  gloss: { position: 'absolute', top: 0, left: 0, right: 0 },
  rim: { borderWidth: 1, opacity: 0.5 },
  icon: { position: 'relative', zIndex: 1, alignItems: 'center', justifyContent: 'center' },
});
