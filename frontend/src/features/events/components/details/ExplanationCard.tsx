import { StyleSheet, Text } from 'react-native';

import { type Theme, useTheme } from '../../../../shared/theme';
import { FlatGlass } from './FlatGlass';

interface Props {
  title: string;
  /** Plain text, already in the language of the app. */
  body: string;
}

/**
 * What the event is, in words: a heading and a paragraph on opaque glass. The generous padding
 * keeps the line under 80 characters inside the reading column.
 */
export function ExplanationCard({ title, body }: Props) {
  const theme = useTheme();
  const styles = createStyles(theme);

  return (
    <FlatGlass solid padding={theme.spacing.xl} style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      <Text style={styles.body}>{body}</Text>
    </FlatGlass>
  );
}

// Purely visual styles from theme tokens, left out of mutation testing (convencions/testing.md).
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    card: { gap: spacing.md },
    title: { ...typography.title, color: colors.text.primary },
    body: { ...typography.body, color: colors.text.primary },
  });
}
// Stryker restore all
