import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '../theme';
import { useReduceTransparency } from './useReduceTransparency';

const TOP_HIGHLIGHT = 'rgba(255,255,255,0.5)';

interface Props {
  children: ReactNode;
  /** Fills the height of its parent, so the content inside can scroll (side panels). */
  fill?: boolean;
  /**
   * Hides what overflows the panel (the default). Off, a menu that opens out of the panel (the
   * language of the admin top bar) is not cut; the glass keeps its rounded corners.
   */
  clip?: boolean;
}

/**
 * Floating glass layer (receptes.md). The background opacity of surface.glass is what
 * gives the contrast, not the blur. With "Reduce transparency" it becomes opaque.
 */
export function GlassPanel({ children, fill = false, clip = true }: Props) {
  const theme = useTheme();
  const reduceTransparency = useReduceTransparency();
  const { surface } = theme.colors;
  // Without clipping, each layer rounds its own corners.
  const rounded = !clip && { borderRadius: theme.radii.lg };

  return (
    <View
      style={[
        styles.wrapper,
        clip && styles.clip,
        fill && styles.fill,
        {
          borderRadius: theme.radii.lg,
          borderColor: surface.glassBorder,
          boxShadow: `0 10px 32px ${theme.colors.accentGlow}4D`,
        },
      ]}
    >
      {!reduceTransparency && (
        <BlurView
          intensity={theme.blur.glassLight}
          tint={theme.name === 'dia' ? 'light' : 'dark'}
          style={[StyleSheet.absoluteFill, rounded]}
        />
      )}
      <View
        style={[
          fill && styles.fill,
          rounded,
          {
            backgroundColor: reduceTransparency ? surface.glassSolid : surface.glass,
            padding: theme.spacing.md,
          },
        ]}
      >
        {children}
      </View>
      <View
        style={[
          styles.highlight,
          // Unclipped, the line keeps off the rounded corners.
          !clip && { left: theme.radii.lg, right: theme.radii.lg },
          { backgroundColor: TOP_HIGHLIGHT },
        ]}
        pointerEvents="none"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { borderWidth: 1 },
  clip: { overflow: 'hidden' },
  fill: { flex: 1 },
  highlight: { position: 'absolute', top: 0, left: 0, right: 0, height: 1 },
});
