import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../../shared/theme';
import { StatusPanel } from '../../../../shared/ui';
import type { UsageMetrics } from '../api/supervision';
import { useUsageMetrics } from '../hooks/useSupervision';
import { SupervisionSection } from './SupervisionSection';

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

/**
 * A figure with its name. The screen reader reads them together, with the metric when the tile
 * only shows the period («Registres nous, últims 7 dies: 12»; WCAG 1.3.1 and 2.4.6).
 */
function Tile({ label, value, metric }: { label: string; value: number; metric?: string }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const styles = metricStyles(theme);
  const shown = new Intl.NumberFormat(i18n.language).format(value);
  const spoken = metric
    ? t('admin.supervision.metrics.windowFigure', { metric, window: label, value: shown })
    : t('admin.supervision.metrics.figure', { label, value: shown });

  return (
    <View accessible accessibilityLabel={spoken} style={styles.tile}>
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
        {WINDOWS.map((name) => {
          const metric = t(`admin.supervision.metrics.${name}`);
          return (
            <View key={name} style={styles.row}>
              <Text style={styles.rowTitle}>{metric}</Text>
              <View style={styles.tiles}>
                <Tile
                  metric={metric}
                  label={t('admin.supervision.metrics.last7Days')}
                  value={data[name].last_7_days}
                />
                <Tile
                  metric={metric}
                  label={t('admin.supervision.metrics.last30Days')}
                  value={data[name].last_30_days}
                />
              </View>
            </View>
          );
        })}
        <Text style={styles.updated}>{t('admin.supervision.metrics.updatedAt', { time })}</Text>
      </View>
    );
  }

  return (
    <SupervisionSection title={t('admin.supervision.metrics.title')}>{content}</SupervisionSection>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function metricStyles(theme: Theme) {
  const { spacing, colors, typography, radii } = theme;
  return {
    body: { gap: spacing.md },
    tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    // A tile stands out on the section with the soft layer used on glass (onGlass).
    tile: {
      flexGrow: 1,
      flexBasis: 160,
      padding: spacing.md,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.onGlass,
    },
    value: { ...typography.headline, color: colors.text.primary },
    label: { ...typography.caption, color: colors.text.secondary },
    row: { gap: spacing.xs },
    rowTitle: { ...typography.bodyStrong, color: colors.text.primary },
    updated: { ...typography.caption, color: colors.text.secondary },
  } as const;
}
// Stryker restore all
