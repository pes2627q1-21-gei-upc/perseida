import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { useTheme } from '../../../../shared/theme';

/**
 * A section of the supervision page on a solid surface: it scrolls with the page, so it is not
 * glass (glass is only for floating layers, estetica-frutiger-cosmo), and the error panel inside
 * it keeps its own glass without glass on glass.
 */
export function SupervisionSection({ title, children }: { title: string; children: ReactNode }) {
  const { spacing, colors, typography, radii } = useTheme();

  return (
    <View
      style={{
        gap: spacing.md,
        padding: spacing.lg,
        borderRadius: radii.lg,
        borderWidth: 1,
        borderColor: colors.surface.glassBorder,
        backgroundColor: colors.surface.glassSolid,
      }}
    >
      <Text accessibilityRole="header" style={[typography.title, { color: colors.text.primary }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}
