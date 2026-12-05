import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { readingMaxWidth, useTheme } from '../../../shared/theme';
import { GlassPanel } from '../../../shared/ui';

interface PageProps {
  /** Header of the view; without it the TopBar is the only one (the question, issue #665). */
  title?: string;
  /** Height the TopBar covers from the top: the content starts under it. */
  topInset: number;
  children: ReactNode;
}

/** Scrolling column of the quiz views, under the TopBar and at a readable width. */
export function QuizPage({ title, topInset, children }: PageProps) {
  const { colors, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      testID="quiz-page"
      contentContainerStyle={{
        paddingTop: Math.max(insets.top + spacing.md, topInset + spacing.md),
        paddingBottom: insets.bottom + spacing.xxl,
        paddingLeft: insets.left + spacing.md,
        paddingRight: insets.right + spacing.md,
      }}
    >
      <View style={[styles.column, { maxWidth: readingMaxWidth, gap: spacing.md }]}>
        {title ? (
          <Text
            accessibilityRole="header"
            style={[typography.headline, { color: colors.text.primary }]}
          >
            {title}
          </Text>
        ) : null}
        {children}
      </View>
    </ScrollView>
  );
}

/** A message the screen reader announces (notice or error), in a glass panel. */
export function QuizAlert({ message }: { message: string }) {
  const { colors, typography } = useTheme();

  return (
    <GlassPanel>
      <Text
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={[typography.body, { color: colors.text.primary }]}
      >
        {message}
      </Text>
    </GlassPanel>
  );
}

const styles = StyleSheet.create({
  column: { width: '100%', alignSelf: 'center' },
});
