import { LinearGradient } from 'expo-linear-gradient';
import type { ComponentRef, ReactNode, Ref } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../theme';

/** The highlight covers the top 46 % so it never lightens the body under the text (tokens.md). */
const HIGHLIGHT_HEIGHT = '46%';

interface Props {
  testID?: string;
  label: string;
  /** Accessible name when the visible label needs context; it must start with the label (WCAG 2.5.3). */
  accessibilityLabel?: string;
  onPress: () => void;
  accessibilityHint?: string;
  /** Decorative icon before the label; the label carries the meaning. */
  icon?: ReactNode;
  /** An action is in progress: the button is announced as busy and ignores taps (WCAG 4.1.2). */
  busy?: boolean;
  /** When disabled, the button cannot be pressed and reduces opacity. */
  disabled?: boolean;
  /** Lets the caller give the focus back to the button after it has been drawn again. */
  buttonRef?: Ref<ComponentRef<typeof Pressable>>;
  /** The main action of a screen: taller target and the `title` type (TG-868). */
  large?: boolean;
}

/** Main action button with the "gel" material. Simple version: no sound or animation yet. */
export function GelButton({
  testID,
  label,
  accessibilityLabel,
  onPress,
  accessibilityHint,
  icon,
  busy = false,
  disabled = false,
  buttonRef,
  large = false,
}: Props) {
  const theme = useTheme();
  const { gel } = theme.colors;
  const isDisabled = disabled || busy;

  return (
    <Pressable
      testID={testID}
      ref={buttonRef}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy }}
      disabled={isDisabled}
      onPress={onPress}
      style={{
        minHeight: large ? theme.touch.large : theme.touch.min,
        borderRadius: theme.radii.pill,
        overflow: 'hidden',
        boxShadow: `0 8px 20px ${gel.rim}99`,
        opacity: isDisabled ? 0.6 : 1,
      }}
    >
      {({ pressed }) => (
        <>
          <LinearGradient
            colors={pressed ? [gel.bodyPressed, gel.bodyPressed] : gel.body}
            style={StyleSheet.absoluteFill}
          />
          {!pressed && (
            <LinearGradient
              colors={gel.highlight}
              style={[styles.highlight, { height: HIGHLIGHT_HEIGHT }]}
              pointerEvents="none"
            />
          )}
          <View
            style={[
              StyleSheet.absoluteFill,
              styles.rim,
              { borderRadius: theme.radii.pill, borderColor: gel.rim },
            ]}
            pointerEvents="none"
          />
          <View
            style={[
              styles.content,
              {
                gap: theme.spacing.sm,
                paddingHorizontal: theme.spacing.lg,
                paddingVertical: theme.spacing.sm,
              },
            ]}
          >
            {icon}
            <Text
              style={[
                large ? theme.typography.title : theme.typography.bodyStrong,
                { color: gel.text },
              ]}
            >
              {label}
            </Text>
          </View>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  highlight: { position: 'absolute', top: 0, left: 0, right: 0 },
  rim: { borderWidth: 1, opacity: 0.5 },
  content: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
