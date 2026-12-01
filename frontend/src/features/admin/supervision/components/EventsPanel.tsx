import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../../shared/theme';
import {
  GelSegmented,
  GlassPanel,
  QuietButton,
  type SegmentOption,
  StatusPanel,
} from '../../../../shared/ui';
import type { SupervisedCategory, SupervisedEvent } from '../api/supervision';
import { useSupervisedEvents } from '../hooks/useSupervision';
import { type Period, PERIODS, periodRange } from '../period';

const CATEGORIES: readonly SupervisedCategory[] = ['lunar', 'solar', 'meteor_shower', 'launch'];
type CategoryChoice = SupervisedCategory | 'all';

/** One event of the list on a solid surface, read as a single item by the screen reader. */
function EventRow({ event }: { event: SupervisedEvent }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const styles = eventStyles(theme);
  const starts = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(event.starts_at));
  const category = i18n.exists(`events.category.${event.category}`)
    ? t(`events.category.${event.category}`)
    : event.category;
  const counts = [
    t('admin.supervision.events.subscriptions', { count: event.subscriptions }),
    t('admin.supervision.events.posts', { count: event.posts }),
    t('admin.supervision.events.outings', { count: event.outings }),
  ].join(' · ');

  return (
    <View
      accessible
      accessibilityLabel={`${event.title}. ${category}. ${starts} UTC. ${counts}`}
      style={styles.row}
    >
      <Text style={styles.rowTitle}>{event.title}</Text>
      <Text style={styles.meta}>{`${category} · ${starts} UTC`}</Text>
      <Text style={styles.counts}>{counts}</Text>
    </View>
  );
}

/** Published events with their activity, filtered by category and period (TG-79 criteri 2). */
export function EventsPanel() {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = eventStyles(theme);
  const [category, setCategory] = useState<CategoryChoice>('all');
  const [period, setPeriod] = useState<Period>('all');
  const query = {
    ...(category === 'all' ? {} : { category }),
    ...periodRange(period),
  };
  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useSupervisedEvents(query);
  const texts = {
    loadingLabel: t('admin.supervision.events.loading'),
    retry: t('admin.supervision.retry'),
    retryHint: t('admin.supervision.events.retryHint'),
  };

  const categoryOptions: SegmentOption<CategoryChoice>[] = [
    { value: 'all', label: t('admin.supervision.events.allCategories') },
    ...CATEGORIES.map((value) => ({ value, label: t(`events.category.${value}`) })),
  ];
  const periodOptions: SegmentOption<Period>[] = PERIODS.map((value) => ({
    value,
    label: t(`admin.supervision.events.period.${value}`),
  }));

  const events = data?.pages.flatMap((page) => page.items) ?? [];
  let content;
  if (isLoading) {
    content = <StatusPanel state="loading" texts={texts} />;
  } else if (isError && events.length === 0) {
    content = (
      <StatusPanel
        state="error"
        code={error?.code ?? 'INTERNAL_ERROR'}
        texts={texts}
        onRetry={error?.retryable === false ? undefined : () => void refetch()}
      />
    );
  } else if (events.length === 0) {
    content = <Text style={styles.empty}>{t('admin.supervision.events.empty')}</Text>;
  } else {
    content = (
      <View style={styles.list}>
        {events.map((event) => (
          <EventRow key={event.id} event={event} />
        ))}
        {hasNextPage ? (
          <QuietButton
            label={t('admin.supervision.events.loadMore')}
            onPress={() => void fetchNextPage()}
            busy={isFetchingNextPage}
          />
        ) : null}
      </View>
    );
  }

  return (
    <GlassPanel>
      <View style={styles.panel}>
        <Text accessibilityRole="header" style={styles.title}>
          {t('admin.supervision.events.title')}
        </Text>
        <GelSegmented
          kind="choice"
          accessibilityLabel={t('admin.supervision.events.categoryLabel')}
          options={categoryOptions}
          value={category}
          onChange={setCategory}
        />
        <GelSegmented
          kind="choice"
          accessibilityLabel={t('admin.supervision.events.periodLabel')}
          options={periodOptions}
          value={period}
          onChange={setPeriod}
        />
        {content}
      </View>
    </GlassPanel>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function eventStyles(theme: Theme) {
  const { spacing, colors, typography, radii } = theme;
  return {
    panel: { gap: spacing.md },
    title: { ...typography.title, color: colors.text.primary },
    list: { gap: spacing.sm },
    // A solid surface inside the glass panel: no glass on glass (receptes.md).
    row: {
      gap: spacing.xs,
      padding: spacing.md,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.glassSolid,
    },
    rowTitle: { ...typography.bodyStrong, color: colors.text.primary },
    meta: { ...typography.caption, color: colors.text.secondary },
    counts: { ...typography.caption, color: colors.text.primary },
    empty: { ...typography.body, color: colors.text.secondary },
  } as const;
}
// Stryker restore all
