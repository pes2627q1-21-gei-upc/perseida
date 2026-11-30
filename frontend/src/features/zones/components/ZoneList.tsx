import { type ReactElement, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, FlatList, Platform, ScrollView, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { AppError } from '../../../shared/errors';
import { readingMaxWidth, type Theme, useTheme } from '../../../shared/theme';
import { GlassPanel, StatusPanel } from '../../../shared/ui';
import { useTabBarInset } from '../../navigation/useTabBarInset';
import type { RecommendedZone } from '../api/recommendedZones';
import { ZoneRow } from './ZoneRow';

interface Props {
  status: 'loading' | 'error' | 'success';
  zones: RecommendedZone[];
  error: AppError | null;
  /** Asks again; offered only for transient errors (the hook never retries by itself). */
  onRetry: () => void;
  /** Room at the top for the floating bar of the screen. */
  topInset?: number;
  /** What goes above the zones and scrolls with them, in every state of the list. */
  header?: ReactElement;
}

/**
 * The recommended zones (TG-72), in the order of the API, each on glass; or the loading, empty
 * or error state of the list. Whatever the state, the header scrolls with it, so nothing is cut
 * off on short screens (WCAG 1.4.10). It leaves room for the floating tab bar under the zones.
 */
export function ZoneList({ status, zones, error, onRetry, topInset = 0, header }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { spacing } = theme;
  const styles = createStyles(theme);
  const insets = useSafeAreaInsets();
  const tabBarInset = useTabBarInset();
  const texts = {
    loadingLabel: t('zones.loading'),
    retry: t('zones.retry'),
    retryHint: t('zones.retryHint'),
  };
  const empty = status === 'success' && zones.length === 0 ? t('zones.empty') : undefined;

  useEffect(() => {
    // Android reads the live region by itself; iOS needs an explicit announcement.
    if (empty && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(empty);
  }, [empty]);

  // Keeps the zones clear of the safe areas, of the bar at the top and of the tab bar (tested).
  const padding = {
    paddingTop: topInset + spacing.md,
    paddingBottom: tabBarInset + spacing.md,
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
      accessibilityLabel={t('zones.list.label')}
      data={zones}
      // Stryker disable next-line ArrowFunction: React keys, not seen by the person nor the tests.
      keyExtractor={(zone) => zone.id}
      renderItem={({ item }) => (
        <GlassPanel>
          <ZoneRow zone={item} />
        </GlassPanel>
      )}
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
