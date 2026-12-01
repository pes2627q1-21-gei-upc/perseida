import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../../shared/theme';
import { GlassPanel, StatusPanel } from '../../../../shared/ui';
import type { UsageMetrics } from '../api/supervision';
import { useUsageMetrics } from '../hooks/useSupervision';

type Window = keyof Pick<
  UsageMetrics,
  'new_users' | 'subscriptions' | 'posts' | 'outings' | 'chat_messages'
>;
const WINDOWS: readonly Window[] = [
  'new_users',
  'subscriptions',
  'posts',
  'outings',
  'chat_messages',
];

/** A figure with its name; the screen reader reads both together («Usuaris actius avui: 3»). */
function Tile({ label, value }: { label: string; value: number }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const styles = metricStyles(theme);
  const shown = new Intl.NumberFormat(i18n.language).format(value);

  return (
    <View
      accessible
      accessibilityLabel={t('admin.supervision.metrics.figure', { label, value: shown })}
      style={styles.tile}
    >
      <Text style={styles.value}>{shown}</Text>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

/** Usage metrics of the platform (TG-79 criteri 3): figures of the moment, no history. */
export function MetricsPanel() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const styles = metricStyles(theme);
  const { data, isLoading, isError, error, refetch } = useUsageMetrics();
  const texts = {
    loadingLabel: t('admin.supervision.metrics.loading'),
    retry: t('admin.supervision.retry'),
    retryHint: t('admin.supervision.metrics.retryHint'),
  };

  let content;
  if (isLoading) {
    content = <StatusPanel state="loading" texts={texts} />;
  } else if (isError || !data) {
    content = (
      <StatusPanel
        state="error"
        code={error?.code ?? 'INTERNAL_ERROR'}
        texts={texts}
        onRetry={error?.retryable === false ? undefined : () => void refetch()}
      />
    );
  } else {
    const time = new Intl.DateTimeFormat(i18n.language, { timeStyle: 'short' }).format(
      new Date(data.generated_at),
    );
    content = (
      <View style={styles.body}>
        <View style={styles.tiles}>
          <Tile label={t('admin.supervision.metrics.totalUsers')} value={data.total_users} />
          <Tile label={t('admin.supervision.metrics.activeToday')} value={data.active_today} />
          <Tile
            label={t('admin.supervision.metrics.activeLast7Days')}
            value={data.active_last_7_days}
          />
        </View>
        {WINDOWS.map((name) => (
          <View key={name} style={styles.row}>
            <Text style={styles.rowTitle}>{t(`admin.supervision.metrics.${name}`)}</Text>
            <View style={styles.tiles}>
              <Tile
                label={t('admin.supervision.metrics.last7Days')}
                value={data[name].last_7_days}
              />
              <Tile
                label={t('admin.supervision.metrics.last30Days')}
                value={data[name].last_30_days}
              />
            </View>
          </View>
        ))}
        <Text style={styles.updated}>{t('admin.supervision.metrics.updatedAt', { time })}</Text>
      </View>
    );
  }

  return (
    <GlassPanel>
      <View style={styles.panel}>
        <Text accessibilityRole="header" style={styles.title}>
          {t('admin.supervision.metrics.title')}
        </Text>
        {content}
      </View>
    </GlassPanel>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function metricStyles(theme: Theme) {
  const { spacing, colors, typography, radii } = theme;
  return {
    panel: { gap: spacing.md },
    title: { ...typography.title, color: colors.text.primary },
    body: { gap: spacing.md },
    tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    // A solid surface inside the glass panel: no glass on glass (receptes.md).
    tile: {
      flexGrow: 1,
      flexBasis: 160,
      padding: spacing.md,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.glassSolid,
    },
    value: { ...typography.headline, color: colors.text.primary },
    label: { ...typography.caption, color: colors.text.secondary },
    row: { gap: spacing.xs },
    rowTitle: { ...typography.bodyStrong, color: colors.text.primary },
    updated: { ...typography.caption, color: colors.text.secondary },
  } as const;
}
// Stryker restore all
