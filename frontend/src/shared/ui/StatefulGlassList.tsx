import { type ReactElement, type ReactNode, useEffect } from 'react';
import { AccessibilityInfo, FlatList, Platform, ScrollView, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { AppError } from '../errors';
import { readingMaxWidth, type Theme, useTheme } from '../theme';
import { GlassPanel } from './GlassPanel';
import { StatusPanel } from './StatusPanel';

export interface StatefulGlassListTexts {
  loadingLabel: string;
  retry: string;
  retryHint: string;
  /** Said when the request worked and there is nothing to list. */
  empty: string;
  /** Name of the list for screen readers. */
  listLabel: string;
}

interface Props<T> {
  status: 'loading' | 'error' | 'success';
  items: T[];
  error: AppError | null;
  /** Asks again; offered only for transient errors (the hook never retries by itself). */
  onRetry: () => void;
  /** What goes inside the glass panel of each item. */
  renderItem: (item: T) => ReactNode;
  keyExtractor: (item: T, index: number) => string;
  texts: StatefulGlassListTexts;
  /** Room at the top for the floating bar of the screen. */
  topInset?: number;
  /** Room at the bottom (safe area or floating tab bar), decided by the screen. */
  bottomInset: number;
  /** What goes above the items and scrolls with them, in every state of the list. */
  header?: ReactElement;
}

/**
 * A list of items, each on glass, or the loading, empty or error state of the list. Whatever the
 * state, the header scrolls with it, so nothing is cut off on short screens (WCAG 1.4.10).
 */
export function StatefulGlassList<T>({
  status,
  items,
  error,
  onRetry,
  renderItem,
  keyExtractor,
  texts,
  topInset = 0,
  bottomInset,
  header,
}: Props<T>) {
  const theme = useTheme();
  const { spacing } = theme;
  const styles = createStyles(theme);
  const insets = useSafeAreaInsets();
  const empty = status === 'success' && items.length === 0 ? texts.empty : undefined;

  useEffect(() => {
    // Android reads the live region by itself; iOS needs an explicit announcement.
    if (empty && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(empty);
  }, [empty]);

  // Keeps the items clear of the safe areas, of the bar at the top and of the bottom inset (tested).
  const padding = {
    paddingTop: topInset + spacing.md,
    paddingBottom: bottomInset + spacing.md,
    paddingLeft: insets.left + spacing.md,
    paddingRight: insets.right + spacing.md,
  };

  let state: ReactElement | null = null;
  if (status === 'loading') state = <StatusPanel state="loading" texts={texts} />;
  else if (status === 'error') {
    state = (
      <StatusPanel
        state="error"
        texts={texts}
        code={error?.code ?? 'GENERIC_FINAL'}
        onRetry={error?.retryable ? onRetry : undefined}
      />
    );
  } else if (empty) {
    state = (
      <GlassPanel>
        <Text accessibilityLiveRegion="polite" style={styles.emptyText}>
          {empty}
        </Text>
      </GlassPanel>
    );
  }

  if (state) {
    return (
      <ScrollView contentContainerStyle={[styles.column, styles.grow, styles.list, padding]}>
        {header}
        {state}
      </ScrollView>
    );
  }

  return (
    <FlatList
      accessibilityRole="list"
      accessibilityLabel={texts.listLabel}
      data={items}
      keyExtractor={keyExtractor}
      renderItem={({ item }) => <GlassPanel>{renderItem(item)}</GlassPanel>}
      ListHeaderComponent={header}
      contentContainerStyle={[styles.column, styles.list, padding]}
    />
  );
}

// Purely visual styles, all from theme tokens. They are left out of mutation testing on
// purpose: a changed padding or colour is not behaviour a unit test should pin down
// (convencions/testing.md, «Mutation testing»). Behaviour stays in the JSX above.
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    column: { width: '100%', alignSelf: 'center', maxWidth: readingMaxWidth },
    grow: { flexGrow: 1 },
    list: { gap: spacing.md },
    emptyText: { ...typography.body, textAlign: 'center', color: colors.text.primary },
  });
}
// Stryker restore all
