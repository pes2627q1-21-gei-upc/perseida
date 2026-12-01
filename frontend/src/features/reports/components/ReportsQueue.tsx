import { type ComponentRef, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, useWindowDimensions, View } from 'react-native';

import { moveFocusTo } from '../../../shared/a11y/moveFocusTo';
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
 * resolve it. A failed resolution is told inline and the list stays as it was; a good one is
 * announced and the focus goes to the title, because the button that was pressed leaves.
 * The title, the filters and every message sit on solid surfaces: the page behind is the sky,
 * where the text would not reach the contrast of WCAG 1.4.3.
 */
export function ReportsQueue() {
  const { t } = useTranslation();
  const styles = queueStyles(useTheme());
  const wide = useWindowDimensions().width >= breakpoints.tablet;
  const [status, setStatus] = useState<ReportStatus>('pending');
  const [contentType, setContentType] = useState<ReportedContentType | undefined>(undefined);
  const queue = useReportsQueue({ status, contentType });
  const resolve = useResolveReport();
  const title = useRef<ComponentRef<typeof View>>(null);

  const reports = queue.data?.pages.flatMap((page) => page.items) ?? [];
  const statusTexts = {
    loadingLabel: t('admin.reports.loading'),
    retry: t('admin.reports.retry'),
    retryHint: t('admin.reports.retryHint'),
  };

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        {/* The header is the view, so it can take the focus: on the web `tabIndex` is not for Text. */}
        <View ref={title} accessible accessibilityRole="header" tabIndex={-1}>
          <Text style={styles.title}>{t('admin.reports.title')}</Text>
        </View>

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
      </View>

      {resolve.isError && (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          {errorMessage(t, resolve.error.code, resolve.error.retryable)}
        </Text>
      )}

      {resolve.isSuccess && (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {t(`admin.reports.resolved.${resolve.variables.status}`)}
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
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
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
              busy={resolve.isPending}
              onResolve={(reportId, next) =>
                resolve.mutate(
                  { reportId, status: next },
                  {
                    onSuccess: () => {
                      // Stryker disable next-line ConditionalExpression: the ref is set once mounted; the guard is for the type.
                      if (title.current) moveFocusTo(title.current);
                    },
                  },
                )
              }
            />
          ))}
        </View>
      )}

      {queue.hasNextPage && (
        <View style={styles.more}>
          <QuietButton
            label={t('admin.reports.more')}
            busy={queue.isFetchingNextPage}
            onPress={() => void queue.fetchNextPage()}
          />
        </View>
      )}
    </View>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function queueStyles({ spacing, colors, typography, radii }: Theme) {
  // Solid, not glass: no new blur, and the contrast does not depend on the sky behind.
  const surface = {
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.surface.glassBorder,
    backgroundColor: colors.surface.glassSolid,
  } as const;
  return {
    page: { gap: spacing.lg },
    header: { ...surface, gap: spacing.md },
    title: { ...typography.headline, color: colors.text.primary },
    list: { gap: spacing.md },
    // One style for what the page says about itself: nothing to show, an announcement, a failure.
    notice: { ...surface, ...typography.body, color: colors.text.primary },
    error: { ...surface, ...typography.body, color: colors.state.danger },
    // The button keeps its size on a desktop instead of filling the whole row.
    more: { alignSelf: 'flex-start' },
  } as const;
}
// Stryker restore all
