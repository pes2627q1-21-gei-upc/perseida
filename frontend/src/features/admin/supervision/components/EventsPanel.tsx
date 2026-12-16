import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../../shared/theme';
import { errorMessage } from '../../../../shared/errors';
import { GelSegmented, QuietButton, type SegmentOption, StatusPanel } from '../../../../shared/ui';
import type { SupervisedCategory, SupervisedEvent } from '../api/supervision';
import { useSupervisedEvents } from '../hooks/useSupervision';
import { formatEventDates } from '../eventDates';
import { type Period, PERIODS, periodRange } from '../period';
import { SupervisionSection } from './SupervisionSection';

const CATEGORIES: readonly SupervisedCategory[] = ['lunar', 'solar', 'meteor_shower', 'launch'];
type CategoryChoice = SupervisedCategory | 'all';

/** One event of the list on a solid surface, read as a single item by the screen reader. */
function EventRow({ event }: { event: SupervisedEvent }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const styles = eventStyles(theme);
  const dates = formatEventDates(event.starts_at, event.ends_at, i18n.language);
  const category = i18n.exists(`events.category.${event.category}`)
    ? t(`events.category.${event.category}`)
    : event.category;
  const source = i18n.exists(`admin.supervision.events.source.${event.source}`)
    ? t(`admin.supervision.events.source.${event.source}`)
    : event.source;
  const counts = [
    t('admin.supervision.events.subscriptions', { count: event.subscriptions }),
    t('admin.supervision.events.posts', { count: event.posts }),
    t('admin.supervision.events.outings', { count: event.outings }),
  ].join(' · ');

  return (
    <View
      accessible
      accessibilityRole="listitem"
      accessibilityLabel={`${event.title}. ${category}. ${dates}. ${source}. ${counts}`}
      style={styles.row}
    >
      <Text style={styles.rowTitle}>{event.title}</Text>
      <Text style={styles.meta}>{`${category} · ${dates} · ${source}`}</Text>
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
    isFetchNextPageError,
    isRefetching,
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
  } else {
    content = (
      <View
        accessibilityRole="list"
        accessibilityLabel={t('admin.supervision.events.list.label')}
        style={styles.list}
      >
        {events.map((event) => (
          <EventRow key={event.id} event={event} />
        ))}
        {/* The next page or a refetch (focus, reconnection) failed: the events already shown
            stay, with the error and a retry (review of PR #199). */}
        {isError && error ? (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
            {errorMessage(t, error.code, error.retryable)}
          </Text>
        ) : null}
        {isError && !isFetchNextPageError && error?.retryable !== false ? (
          <QuietButton
            label={t('admin.supervision.retry')}
            accessibilityHint={t('admin.supervision.events.retryHint')}
            onPress={() => void refetch()}
            busy={isRefetching}
          />
        ) : null}
        {hasNextPage ? (
          <QuietButton
            label={t(
              isFetchNextPageError
                ? 'admin.supervision.retry'
                : 'admin.supervision.events.loadMore',
            )}
            accessibilityHint={
              isFetchNextPageError ? t('admin.supervision.events.retryHint') : undefined
            }
            onPress={() => void fetchNextPage()}
            busy={isFetchingNextPage}
          />
        ) : null}
      </View>
    );
  }
  // How many events are shown, announced when a filter changes (WCAG 4.1.3).
  const summary =
    isLoading || (isError && events.length === 0)
      ? ''
      : events.length === 0
        ? t('admin.supervision.events.empty')
        : t('admin.supervision.events.shown', { count: events.length });

  return (
    <SupervisionSection title={t('admin.supervision.events.title')}>
      <GelSegmented
        wrap
        kind="choice"
        accessibilityLabel={t('admin.supervision.events.categoryLabel')}
        options={categoryOptions}
        value={category}
        onChange={setCategory}
      />
      <GelSegmented
        wrap
        kind="choice"
        accessibilityLabel={t('admin.supervision.events.periodLabel')}
        options={periodOptions}
        value={period}
        onChange={setPeriod}
      />
      <Text accessibilityLiveRegion="polite" style={styles.summary}>
        {summary}
      </Text>
      {content}
    </SupervisionSection>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function eventStyles(theme: Theme) {
  const { spacing, colors, typography, radii } = theme;
  return {
    list: { gap: spacing.sm },
    // A row stands out on the section with the soft layer used on glass (onGlass).
    row: {
      gap: spacing.xs,
      padding: spacing.md,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.onGlass,
    },
    rowTitle: { ...typography.bodyStrong, color: colors.text.primary },
    meta: { ...typography.caption, color: colors.text.secondary },
    counts: { ...typography.caption, color: colors.text.primary },
    summary: { ...typography.caption, color: colors.text.secondary },
    error: { ...typography.body, color: colors.text.primary },
  } as const;
}
// Stryker restore all
