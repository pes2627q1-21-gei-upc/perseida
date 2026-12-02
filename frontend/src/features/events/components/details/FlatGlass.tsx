import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewProps } from 'react-native';

import { type Theme, useTheme } from '../../../../shared/theme';
import { useReduceTransparency } from '../../../../shared/ui/useReduceTransparency';

interface Props extends ViewProps {
  children: ReactNode;
  /** Inner padding; a step of the spacing scale. Medium by default. */
  padding?: number;
  /**
   * Always the opaque glass, for long reading text: the scene behind must not show through a
   * paragraph (receptes.md: long content is not glass). The lit top edge stays.
   */
  solid?: boolean;
}

/**
 * A card of flat glass: the translucent glass of the theme with its border and the lit top
 * edge, but no blur. Lists of cards cannot afford one blur each (receptes.md: 2-3 per screen),
 * and the contrast comes from the alpha of the glass, not from the blur. With "Reduce
 * transparency" it turns into the opaque glass.
 */
export function FlatGlass({ children, padding, solid, style, ...rest }: Props) {
  const theme = useTheme();
  const styles = createStyles(theme);
  const reduceTransparency = useReduceTransparency();
  const { surface } = theme.colors;

  return (
    <View
      {...rest}
      testID="flat-glass"
      style={[
        styles.card,
        {
          backgroundColor: reduceTransparency || solid ? surface.glassSolid : surface.glass,
          padding: padding ?? theme.spacing.md,
        },
        style,
      ]}
    >
      {children}
      <View pointerEvents="none" style={styles.edge} />
    </View>
  );
}

// Purely visual styles from theme tokens, left out of mutation testing (convencions/testing.md).
// Stryker disable all
function createStyles({ colors, radii }: Theme) {
  return StyleSheet.create({
    card: {
      overflow: 'hidden',
      borderWidth: 1,
      borderRadius: radii.lg,
      borderColor: colors.surface.glassBorder,
      // A soft light, not a grey shadow: the same family as the glass panels.
      boxShadow: `0 6px 20px ${colors.accentGlow}33`,
    },
    // The lit top edge: it fades out before the rounded corners.
    edge: {
      position: 'absolute',
      top: 0,
      left: radii.lg,
      right: radii.lg,
      height: 1,
      backgroundColor: colors.surface.glassBorder,
    },
  });
}
// Stryker restore all
