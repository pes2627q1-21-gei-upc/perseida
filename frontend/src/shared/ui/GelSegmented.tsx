import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { focusRingShadow, useTheme } from '../theme';

/** Same limit as GelButton: the highlight never lightens the body under the text. */
const HIGHLIGHT_HEIGHT = '46%';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  /** Decorative icon before the label, drawn in the given colour; the label carries the meaning. */
  icon?: (color: string) => ReactNode;
}

interface Props<T extends string> {
  testID?: string;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Name of the whole control for screen readers. */
  accessibilityLabel: string;
  /**
   * `tabs` when each option shows another view of the screen; `choice` when the options
   * filter or set something (announced as radio buttons, checked or not).
   */
  kind?: 'tabs' | 'choice';
  /**
   * Lets the options go onto another line when they do not fit (many options on a narrow
   * screen, TG-79). Off by default: two or three options always share one line.
   */
  wrap?: boolean;
}

/**
 * Gel pill with segments (TG-52): the selected segment is gel, the others are quiet text on
 * the glass under it. Announced as a tab list or as a group of radio buttons (`kind`).
 */
export function GelSegmented<T extends string>({
  testID,
  options,
  value,
  onChange,
  accessibilityLabel,
  kind = 'tabs',
  wrap = false,
}: Props<T>) {
  const theme = useTheme();
  const { gel, surface, text, focusRing } = theme.colors;
  // The option the keyboard is on (WCAG 2.4.7): only one at a time.
  const [focusedValue, setFocusedValue] = useState<T | null>(null);

  return (
    <View
      accessibilityRole={kind === 'tabs' ? 'tablist' : 'radiogroup'}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.track,
        wrap && styles.wrap,
        {
          // A wrapped track has more than one line: a pill would cut its corners.
          borderRadius: wrap ? theme.radii.lg : theme.radii.pill,
          borderColor: surface.glassBorder,
          padding: theme.spacing.xs,
          gap: theme.spacing.xs,
        },
      ]}
    >
      {options.map((option) => {
        const selected = option.value === value;
        const color = selected ? gel.text : text.primary;
        const shadows = [
          focusedValue === option.value && focusRingShadow(focusRing),
          selected && `0 4px 12px ${gel.rim}99`,
        ]
          .filter(Boolean)
          .join(', ');
        return (
          <Pressable
            key={option.value}
            testID={testID ? `${testID}-${option.value}` : undefined}
            accessibilityRole={kind === 'tabs' ? 'tab' : 'radio'}
            accessibilityLabel={option.label}
            accessibilityState={kind === 'tabs' ? { selected } : { checked: selected }}
            aria-checked={kind === 'tabs' ? undefined : selected}
            onPress={() => {
              if (!selected) onChange(option.value);
            }}
            onFocus={() => setFocusedValue(option.value)}
            onBlur={() => setFocusedValue((current) => (current === option.value ? null : current))}
            style={{
              // Wrapped, each option keeps the width of its text and the line shares the rest.
              ...(wrap ? { flexGrow: 1 } : { flex: 1 }),
              minHeight: theme.touch.min,
              borderRadius: theme.radii.pill,
              overflow: 'hidden',
              boxShadow: shadows || undefined,
            }}
          >
            {selected && (
              <>
                <LinearGradient colors={gel.body} style={StyleSheet.absoluteFill} />
                <LinearGradient
                  colors={gel.highlight}
                  style={[styles.highlight, { height: HIGHLIGHT_HEIGHT }]}
                  pointerEvents="none"
                />
              </>
            )}
            <View
              style={[
                styles.content,
                { gap: theme.spacing.sm, paddingHorizontal: theme.spacing.md },
              ]}
            >
              {option.icon?.(color)}
              <Text style={[theme.typography.bodyStrong, { color, textAlign: 'center' }]}>
                {option.label}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderWidth: 1 },
  wrap: { flexWrap: 'wrap' },
  highlight: { position: 'absolute', top: 0, left: 0, right: 0 },
  content: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
