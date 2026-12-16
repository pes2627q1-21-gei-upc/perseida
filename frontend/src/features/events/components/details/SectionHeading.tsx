import { StyleSheet, Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../../shared/theme';
import { useReduceTransparency } from '../../../../shared/ui/useReduceTransparency';

/**
 * Title of a section of the page. It sits on a small glass pill: plain text on the sky or the
 * lake could not promise its contrast, text on glass can (tokens.md).
 */
export function SectionHeading({ title }: { title: string }) {
  const theme = useTheme();
  const styles = createStyles(theme);
  const reduceTransparency = useReduceTransparency();

  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: reduceTransparency
            ? theme.colors.surface.glassSolid
            : theme.colors.surface.glass,
        },
      ]}
    >
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
    </View>
  );
}

// Purely visual styles from theme tokens, left out of mutation testing (convencions/testing.md).
// Stryker disable all
function createStyles({ colors, radii, spacing, typography }: Theme) {
  return StyleSheet.create({
    pill: {
      alignSelf: 'flex-start',
      borderWidth: 1,
      borderRadius: radii.pill,
      borderColor: colors.surface.glassBorder,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
    },
    title: { ...typography.title, color: colors.text.primary },
  });
}
// Stryker restore all
