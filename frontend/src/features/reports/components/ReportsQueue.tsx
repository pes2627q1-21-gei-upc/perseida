import { type ComponentRef, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useWindowDimensions, type View } from 'react-native';

import { moveFocusTo } from '../../../shared/a11y/moveFocusTo';
import { breakpoints } from '../../../shared/theme';
import { AdminQueueLayout } from '../../admin/components/AdminQueueLayout';
import type { ReportedContentType, ReportStatus } from '../api/reports';
import { useReportsQueue, useResolveReport } from '../hooks/useReportsQueue';
import { ReportFilters } from './ReportFilters';
import { ReportRow } from './ReportRow';

/**
 * Moderation queue of the admin panel (TG-80 criteri 5 and 6): the reports filtered by status
 * and type of content, oldest first and a page at a time, each pending one with the buttons to
 * resolve it.
 */
export function ReportsQueue() {
  const { t } = useTranslation();
  const wide = useWindowDimensions().width >= breakpoints.tablet;
  const [status, setStatus] = useState<ReportStatus>('pending');
  const [contentType, setContentType] = useState<ReportedContentType | undefined>(undefined);
  const queue = useReportsQueue({ status, contentType });
  const resolve = useResolveReport();
  const title = useRef<ComponentRef<typeof View>>(null);

  const reports = queue.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <AdminQueueLayout
      title={t('admin.reports.title')}
      titleRef={title}
      filters={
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
      }
      resolveError={resolve.isError ? resolve.error : null}
      resolveSuccessText={
        resolve.isSuccess ? t(`admin.reports.resolved.${resolve.variables.status}`) : null
      }
      isPending={queue.isPending}
      isError={queue.isError}
      error={queue.isError ? queue.error : null}
      onRetry={() => void queue.refetch()}
      isEmpty={queue.isSuccess && reports.length === 0}
      emptyText={t('admin.reports.empty')}
      hasItems={reports.length > 0}
      listLabel={t('admin.reports.list.label')}
      hasNextPage={Boolean(queue.hasNextPage)}
      isFetchingNextPage={queue.isFetchingNextPage}
      onFetchNextPage={() => void queue.fetchNextPage()}
      moreLabel={t('admin.reports.more')}
      statusTexts={{
        loadingLabel: t('admin.reports.loading'),
        retry: t('admin.reports.retry'),
        retryHint: t('admin.reports.retryHint'),
      }}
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
    </AdminQueueLayout>
  );
}
