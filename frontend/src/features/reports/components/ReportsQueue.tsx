import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, useWindowDimensions, View } from 'react-native';

import { errorMessage } from '../../../shared/errors';
import { breakpoints, type Theme, useTheme } from '../../../shared/theme';
import { QuietButton, StatusPanel } from '../../../shared/ui';
import type { ReportedContentType, ReportStatus } from '../api/reports';
import { useReportsQueue, useResolveReport } from '../hooks/useReportsQueue';
import { ReportFilters } from './ReportFilters';
import { ReportRow } from './ReportRow';

/**
 * Moderation queue of the admin panel (TG-80 criteri 5 and 6): the reports filtered by status
 * and type of content, oldest first and a page at a time, each pending one with the buttons to
 * resolve it. A failed resolution is told inline and the list stays as it was.
 */
export function ReportsQueue() {
  const { t } = useTranslation();
  const styles = queueStyles(useTheme());
  const wide = useWindowDimensions().width >= breakpoints.tablet;
  const [status, setStatus] = useState<ReportStatus>('pending');
  const [contentType, setContentType] = useState<ReportedContentType | undefined>(undefined);
  const queue = useReportsQueue({ status, contentType });
  const resolve = useResolveReport();

  const reports = queue.data?.pages.flatMap((page) => page.items) ?? [];
  const statusTexts = {
    loadingLabel: t('admin.reports.loading'),
    retry: t('admin.reports.retry'),
    retryHint: t('admin.reports.retryHint'),
  };

  return (
    <View style={styles.page}>
      <Text accessibilityRole="header" style={styles.title}>
        {t('admin.reports.title')}
      </Text>

      <ReportFilters
        status={status}
        contentType={contentType}
        onStatusChange={(next) => {
          resolve.reset();
          setStatus(next);
        }}
        onContentTypeChange={(next) => {
          resolve.reset();
          setContentType(next);
        }}
      />

      {resolve.isError && (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          {errorMessage(t, resolve.error.code, resolve.error.retryable)}
        </Text>
      )}

      {queue.isPending && <StatusPanel state="loading" texts={statusTexts} />}

      {/* Also with reports already in cache (a failed refetch or next page): they stay. */}
      {queue.isError && (
        <StatusPanel
          state="error"
          code={queue.error.code}
          onRetry={queue.error.retryable ? () => void queue.refetch() : undefined}
          texts={statusTexts}
        />
      )}

      {queue.isSuccess && reports.length === 0 && (
        <Text accessibilityLiveRegion="polite" style={styles.text}>
          {t('admin.reports.empty')}
        </Text>
      )}

      {reports.length > 0 && (
        <View
          accessibilityRole="list"
          accessibilityLabel={t('admin.reports.list.label')}
          style={styles.list}
        >
          {reports.map((report) => (
            <ReportRow
              key={report.id}
              report={report}
              wide={wide}
              busy={resolve.isPending && resolve.variables.reportId === report.id}
              onResolve={(reportId, next) => resolve.mutate({ reportId, status: next })}
            />
          ))}
        </View>
      )}

      {queue.hasNextPage && (
        <QuietButton
          label={t('admin.reports.more')}
          busy={queue.isFetchingNextPage}
          onPress={() => void queue.fetchNextPage()}
        />
      )}
    </View>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function queueStyles({ spacing, colors, typography }: Theme) {
  return {
    page: { gap: spacing.lg },
    title: { ...typography.headline, color: colors.text.primary },
    list: { gap: spacing.md },
    text: { ...typography.body, color: colors.text.primary },
    error: { ...typography.body, color: colors.state.danger },
  } as const;
}
// Stryker restore all
