import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { useTheme } from '../theme';
import { useReduceTransparency } from './useReduceTransparency';

const TOP_HIGHLIGHT = 'rgba(255,255,255,0.5)';

interface Props {
  children: ReactNode;
  /** Fills the height of its parent, so the content inside can scroll (side panels). */
  fill?: boolean;
  /**
   * The opaque glass on Android, for a panel that floats over text (a top bar over a scrolling
   * page, a sheet over a list): expo-blur does not blur there and the translucent glass lets that
   * text show through (TG-833). On iOS and the web the blur does its job and the glass is kept.
   */
  solid?: boolean;
}

/**
 * Floating glass layer (receptes.md). The background opacity of surface.glass is what
 * gives the contrast, not the blur. With "Reduce transparency" it becomes opaque.
 */
export function GlassPanel({ children, fill = false, solid = false }: Props) {
  const theme = useTheme();
  const reduceTransparency = useReduceTransparency() || (solid && Platform.OS === 'android');
  const { surface } = theme.colors;

  return (
    <View
      style={[
        styles.wrapper,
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
          style={StyleSheet.absoluteFill}
        />
      )}
      <View
        testID="glass-panel"
        style={[
          fill && styles.fill,
          {
            backgroundColor: reduceTransparency ? surface.glassSolid : surface.glass,
            padding: theme.spacing.md,
          },
        ]}
      >
        {children}
      </View>
      <View style={[styles.highlight, { backgroundColor: TOP_HIGHLIGHT }]} pointerEvents="none" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { overflow: 'hidden', borderWidth: 1 },
  fill: { flex: 1 },
  highlight: { position: 'absolute', top: 0, left: 0, right: 0, height: 1 },
});
